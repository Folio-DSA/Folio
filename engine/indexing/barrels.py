"""
Size-balanced Barrels Builder & Store.

Writes into <index_dir>/barrels/:
  - barrel_000.bin, barrel_001.bin, ... : chunks of inverted.bin (~target_bytes each)
  - barrel_map.bin                      : per word_id (20 bytes, little-endian <IQII):
                                            barrel_id (u32)
                                            local_offset (u64)
                                            byte_length (u32)
                                            n_docs (u32)
  - barrels_meta.json                   : summary metadata & per-barrel ranges
"""

from dataclasses import dataclass
import json
from pathlib import Path
import struct
import time
from typing import Iterator, Tuple

# Format from inverted.bin / inverted.offsets (little-endian, standard sizes)
WORD_HDR = struct.Struct("<I")           # 4 bytes: n_docs (u32) at start of each word block
POSTING_HDR = struct.Struct("<IHH")      # 8 bytes: doc_id (u32), freq (u16), n_pos (u16)
INV_OFFSET_ENTRY = struct.Struct("<QI")  # 12 bytes: byte_offset (u64), byte_length (u32)

# Format for barrel_map.bin: 20 bytes per word_id
#   barrel_id (u32), local_offset (u64), byte_length (u32), n_docs (u32)
MAP_ENTRY = struct.Struct("<IQII")

BARREL_MAP_FILE = "barrel_map.bin"
BARRELS_META_FILE = "barrels_meta.json"


@dataclass(slots=True)
class BarrelBuildStats:
    """This is a summary returned by builds_barrels()."""
    num_words: int
    num_barrels: int
    target_bytes: int
    total_bytes: int
    min_barrel_bytes: int
    max_barrel_bytes: int
    elapsed_seconds: float


def barrel_filename(barrel_id: int) -> str:
    """Standard barrel filename: barrel_000.bin, barrel_001.bin, ..."""
    return f"barrel_{barrel_id:03d}.bin"


def _iter_inverted_offsets(offsets_path: Path) -> Tuple[int, Iterator[Tuple[int, int, int]]]:
    """
    Validate inverted.offsets and return (num_words, iterator of (word_id, offset, length)).
    Streaming the offsets file sequentially so that the whole table is not loaded at once.
    """
    file_size = offsets_path.stat().st_size
    if file_size % INV_OFFSET_ENTRY.size != 0:
        raise ValueError(
            f"{offsets_path} size ({file_size} bytes) is not a multiple of "
            f"{INV_OFFSET_ENTRY.size} bytes (<QI). Check how inverted.offsets is packed."
        )
    num_words = file_size // INV_OFFSET_ENTRY.size

    def _gen() -> Iterator[Tuple[int, int, int]]:
        with open(offsets_path, "rb") as off_f:
            for word_id in range(num_words):
                entry = off_f.read(INV_OFFSET_ENTRY.size)
                byte_offset, byte_length = INV_OFFSET_ENTRY.unpack(entry)
                yield word_id, byte_offset, byte_length

    return num_words, _gen()


def build_barrels(
    index_dir: str | Path,
    target_bytes: int = 8 * 1024 * 1024,
) -> BarrelBuildStats:
    """
    Split <index_dir>/inverted.bin into size-balanced barrel files inside
    <index_dir>/barrels/ without loading the full inverted index into RAM.

    Walk words in word_id order (0 .. num_words - 1). Whenever adding the next
    word would push the current non-empty barrel over target_bytes, close the
    current barrel and open a new one.
    """
    if target_bytes <= 0:
        raise ValueError("target_bytes must be a positive integer.")

    start_time = time.perf_counter()

    index_path = Path(index_dir)
    inv_bin_path = index_path / "inverted.bin"
    inv_offsets_path = index_path / "inverted.offsets"

    if not inv_bin_path.exists():
        raise FileNotFoundError(f"Missing {inv_bin_path}")
    if not inv_offsets_path.exists():
        raise FileNotFoundError(f"Missing {inv_offsets_path}")

    barrels_dir = index_path / "barrels"
    barrels_dir.mkdir(parents=True, exist_ok=True)

    # Remove old barrel files from previous runs
    for old_file in barrels_dir.glob("barrel_*.bin"):
        old_file.unlink()

    num_words, offset_iter = _iter_inverted_offsets(inv_offsets_path)

    barrel_id = 0
    current_barrel_file = None
    current_barrel_size = 0
    current_start_wid = 0
    current_word_count = 0
    total_bytes = 0
    barrel_infos = []

    map_path = barrels_dir / BARREL_MAP_FILE

    try:
        with open(inv_bin_path, "rb") as inv_bin, open(map_path, "wb") as map_file:
            for word_id, src_offset, byte_length in offset_iter:
                # Start a new barrel if the current barrel already has data AND adding this word would exceed target_bytes.
                if (
                    current_barrel_file is not None
                    and current_barrel_size > 0
                    and (current_barrel_size + byte_length > target_bytes)
                ):
                    current_barrel_file.close()
                    barrel_infos.append(
                        {
                            "barrel_id": barrel_id,
                            "file": barrel_filename(barrel_id),
                            "size_bytes": current_barrel_size,
                            "start_word_id": current_start_wid,
                            "end_word_id": word_id - 1,
                            "word_count": current_word_count,
                        }
                    )
                    barrel_id += 1
                    current_barrel_file = None
                    current_barrel_size = 0
                    current_word_count = 0

                # Open the barrel on its first word
                if current_barrel_file is None:
                    current_barrel_file = open(
                        barrels_dir / barrel_filename(barrel_id), "wb"
                    )
                    current_start_wid = word_id

                # Read ONLY this single word's raw bytes from inverted.bin
                inv_bin.seek(src_offset)
                raw = inv_bin.read(byte_length)
                if len(raw) != byte_length:
                    raise EOFError(
                        f"Truncated inverted.bin for word_id={word_id}: "
                        f"expected {byte_length} bytes, got {len(raw)}"
                    )

                # Extract n_docs (first 4 bytes of the word block) so BarrelStore.n_docs() can answer directly from barrel_map.bin without touching the disk.
                if byte_length >= WORD_HDR.size:
                    (n_docs,) = WORD_HDR.unpack_from(raw, 0)
                else:
                    n_docs = 0

                # Write the word block into the current barrel and record its map entry
                local_offset = current_barrel_size
                current_barrel_file.write(raw)
                current_barrel_size += byte_length
                current_word_count += 1
                total_bytes += byte_length

                map_file.write(
                    MAP_ENTRY.pack(barrel_id, local_offset, byte_length, n_docs)
                )

            # Close and record the final barrel
            if current_barrel_file is not None:
                current_barrel_file.close()
                current_barrel_file = None
                barrel_infos.append(
                    {
                        "barrel_id": barrel_id,
                        "file": barrel_filename(barrel_id),
                        "size_bytes": current_barrel_size,
                        "start_word_id": current_start_wid,
                        "end_word_id": num_words - 1,
                        "word_count": current_word_count,
                    }
                )
    finally:
        # Guarantee the file handle is closed even if an error interrupts the loop
        if current_barrel_file is not None:
            current_barrel_file.close()

    # Write a small JSON manifest for inspection and BarrelStore startup
    meta = {
        "num_words": num_words,
        "num_barrels": len(barrel_infos),
        "target_bytes": target_bytes,
        "total_bytes": total_bytes,
        "map_file": BARREL_MAP_FILE,
        "map_entry_format": "<IQII",
        "barrels": barrel_infos,
    }
    with open(barrels_dir / BARRELS_META_FILE, "w", encoding="utf-8") as meta_f:
        json.dump(meta, meta_f, indent=2)

    sizes = [b["size_bytes"] for b in barrel_infos]
    elapsed = time.perf_counter() - start_time

    return BarrelBuildStats(
        num_words=num_words,
        num_barrels=len(barrel_infos),
        target_bytes=target_bytes,
        total_bytes=total_bytes,
        min_barrel_bytes=min(sizes) if sizes else 0,
        max_barrel_bytes=max(sizes) if sizes else 0,
        elapsed_seconds=elapsed,
    )

class _LRUNode:
    """Node in the doubly-linked list for O(1) LRU reordering and eviction."""
    __slots__ = ("barrel_id", "data", "size", "prev", "next")

    def __init__(self, barrel_id: int, data: bytes) -> None:
        self.barrel_id = barrel_id
        self.data = data
        self.size = len(data)
        self.prev: "_LRUNode | None" = None
        self.next: "_LRUNode | None" = None


class _BarrelLRUCache:
    """
    Custom byte-bounded LRU cache using a hash map + doubly-linked list.
      - Most recently used barrel sits right after self._head.
      - Least recently used barrel sits right before self._tail.
      - All operations (get, put, evict) run in O(1) time.
    """

    def __init__(self, max_bytes: int) -> None:
        if max_bytes < 0:
            raise ValueError("max_cache_bytes must be non-negative.")
        self.max_bytes = max_bytes
        self.current_bytes = 0
        self._nodes: dict[int, _LRUNode] = {}

        # Sentinel head and tail nodes remove null checks during pointer updates
        self._head = _LRUNode(-1, b"")
        self._tail = _LRUNode(-1, b"")
        self._head.next = self._tail
        self._tail.prev = self._head

    def _remove(self, node: _LRUNode) -> None:
        """Unlink a node from the doubly-linked list in O(1)."""
        prev_node = node.prev
        next_node = node.next
        assert prev_node is not None and next_node is not None
        prev_node.next = next_node
        next_node.prev = prev_node
        node.prev = None
        node.next = None

    def _add_front(self, node: _LRUNode) -> None:
        """Insert a node at the MRU (head) end in O(1)."""
        first = self._head.next
        assert first is not None
        node.prev = self._head
        node.next = first
        self._head.next = node
        first.prev = node

    def _pop_lru(self) -> _LRUNode:
        """Remove and return the LRU node from the tail end in O(1)."""
        lru = self._tail.prev
        assert lru is not None and lru is not self._head
        self._remove(lru)
        return lru

    def get(self, barrel_id: int) -> bytes | None:
        """Return cached barrel bytes and mark as MRU, or None on a cache miss."""
        node = self._nodes.get(barrel_id)
        if node is None:
            return None
        self._remove(node)
        self._add_front(node)
        return node.data

    def put(self, barrel_id: int, data: bytes) -> bool:
        """
        Inserting barrel bytes into the cache, evicting LRU entries as needed to stay
        within self.max_bytes. Return False if the barrel exceeds max_bytes.
        """
        size = len(data)
        if size > self.max_bytes:
            return False

        # If already present we update and promote to MRU
        existing = self._nodes.get(barrel_id)
        if existing is not None:
            self.current_bytes -= existing.size
            self._remove(existing)
            del self._nodes[barrel_id]

        # Evict least recently used barrels until there is room
        while self.current_bytes + size > self.max_bytes and self._nodes:
            evicted = self._pop_lru()
            del self._nodes[evicted.barrel_id]
            self.current_bytes -= evicted.size

        node = _LRUNode(barrel_id, data)
        self._add_front(node)
        self._nodes[barrel_id] = node
        self.current_bytes += size
        return True

    def clear(self) -> None:
        """Releasing all cached barrels from RAM."""
        self._nodes.clear()
        self._head.next = self._tail
        self._tail.prev = self._head
        self.current_bytes = 0

    def __len__(self) -> int:
        return len(self._nodes)


class BarrelStore:
    """
    Selective barrel loader with an in-RAM word map and byte-bounded LRU cache.
    """

    def __init__(
        self,
        index_dir: str | Path,
        max_cache_bytes: int = 256 * 1024 * 1024,
    ) -> None:
        self.index_dir = Path(index_dir)
        self.barrels_dir = self.index_dir / "barrels"
        map_path = self.barrels_dir / BARREL_MAP_FILE

        if not map_path.exists():
            raise FileNotFoundError(
                f"Missing {map_path}. Run build_barrels() first."
            )

        # Load the compact word->(barrel_id, local_offset, byte_length, n_docs) table into RAM once.
        self._map_bytes = map_path.read_bytes()
        if len(self._map_bytes) % MAP_ENTRY.size != 0:
            raise ValueError(
                f"Corrupt {map_path}: size {len(self._map_bytes)} is not a multiple of "
                f"{MAP_ENTRY.size} bytes."
            )
        self._num_words = len(self._map_bytes) // MAP_ENTRY.size

        self._cache = _BarrelLRUCache(max_cache_bytes)
        self._barrel_loads = 0
        self._cache_hits = 0
        self._closed = False

    @property
    def num_words(self) -> int:
        return self._num_words

    def _ensure_open(self) -> None:
        if self._closed:
            raise ValueError("BarrelStore is closed.")

    def _lookup_entry(self, word_id: int) -> Tuple[int, int, int, int]:
        """Return (barrel_id, local_offset, byte_length, n_docs) from RAM in O(1)."""
        self._ensure_open()
        if word_id < 0 or word_id >= self._num_words:
            raise IndexError(
                f"word_id {word_id} out of range (0..{self._num_words - 1})"
            )
        return MAP_ENTRY.unpack_from(self._map_bytes, word_id * MAP_ENTRY.size)

    def n_docs(self, word_id: int) -> int:
        """Returning document frequency from RAM without loading any barrel from disk."""
        _, _, _, doc_freq = self._lookup_entry(word_id)
        return doc_freq

    def _load_barrel(self, barrel_id: int) -> bytes:
        """Fetching a barrel's raw bytes from the LRU cache or we just load it from disk on a miss."""
        cached = self._cache.get(barrel_id)
        if cached is not None:
            self._cache_hits += 1
            return cached

        barrel_path = self.barrels_dir / barrel_filename(barrel_id)
        if not barrel_path.exists():
            raise FileNotFoundError(f"Missing barrel file: {barrel_path}")

        data = barrel_path.read_bytes()
        self._barrel_loads += 1
        self._cache.put(barrel_id, data)
        return data

    def get_postings(self, word_id: int) -> list[tuple[int, int, list[int]]]:
        """
        Return [(doc_id, freq, [positions])] sorted by doc_id.
        Matches engine/verify.py PostingsReader.get() exactly while loading only
        the single barrel containing word_id.
        """
        barrel_id, local_offset, byte_length, _ = self._lookup_entry(word_id)
        barrel_data = self._load_barrel(barrel_id)

        end_pos = local_offset + byte_length
        if end_pos > len(barrel_data):
            raise EOFError(
                f"word {word_id}: slice {local_offset}..{end_pos} exceeds "
                f"barrel_{barrel_id:03d}.bin ({len(barrel_data)} bytes)"
            )

        (n_docs,) = WORD_HDR.unpack_from(barrel_data, local_offset)
        pos = local_offset + WORD_HDR.size
        out: list[tuple[int, int, list[int]]] = []

        for _ in range(n_docs):
            doc_id, freq, n_pos = POSTING_HDR.unpack_from(barrel_data, pos)
            pos += POSTING_HDR.size
            if n_pos > 0:
                positions = list(struct.unpack_from(f"<{n_pos}H", barrel_data, pos))
                pos += 2 * n_pos
            else:
                positions = []
            out.append((doc_id, freq, positions))

        if pos != end_pos:
            raise ValueError(
                f"word {word_id}: entry length ({byte_length}) does not match content"
            )
        return out

    def stats(self) -> dict[str, int]:
        """Return the runtime cache and disk-load metrics."""
        return {
            "barrel_loads": self._barrel_loads,
            "cache_hits": self._cache_hits,
            "cache_bytes": self._cache.current_bytes,
            "cached_barrels": len(self._cache),
            "max_cache_bytes": self._cache.max_bytes,
        }

    def close(self) -> None:
        """Free cached barrel buffers and map bytes."""
        if not self._closed:
            self._cache.clear()
            self._map_bytes = b""
            self._closed = True

    def __enter__(self) -> "BarrelStore":
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.close()