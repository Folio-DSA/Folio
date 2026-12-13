"""
Dynamic Document Addition, Delta Inverted Index, Combined Search & Merge

Files touched inside <index_dir>/:
  - lexicon.json          : updated atomically if a new paper adds unseen words
  - forward.bin/.offsets  : new paper appended in exact doc_id order
  - metadata.jsonl        : new paper metadata line appended
  - docmap.json           : updated if present in <index_dir>
  - delta/delta_log.bin   : append-only binary log of delta postings so restarts keep them

Delta log binary format (little-endian), repeated per added paper:
  doc_id (u32) | n_terms (u32)
  then n_terms times:
    word_id (u32) | freq (u16) | n_pos (u16) | n_pos x position (u16)
"""

from dataclasses import dataclass
from datetime import date
import json
import os
from pathlib import Path
import struct
import threading
import time
from typing import Any, Optional

from engine.indexing.barrels import (
    INV_OFFSET_ENTRY,
    POSTING_HDR,
    WORD_HDR,
    BarrelStore,
    build_barrels,
)
from engine.indexing.forward_index import encode_doc
from engine.tokenizer import tokenize_doc

DELTA_DIR_NAME = "delta"
DELTA_LOG_FILE = "delta_log.bin"

DELTA_DOC_HDR = struct.Struct("<II")  # 8 bytes: doc_id (u32), n_terms (u32)
FWD_OFFSET_STRUCT = struct.Struct("<Q")  # 8 bytes: u64 forward offset


@dataclass(slots=True)
class MergeStats:
    """Summary returned by merge_delta()."""
    merged_docs: int
    total_words: int
    num_barrels: int
    elapsed_seconds: float


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    """Write to a sibling temp file then atomically replace target (readers never see partial files)."""
    tmp_path = target.with_name(target.name + ".tmp")
    with open(tmp_path, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp_path, target)


def _atomic_write_json(target: Path, obj: Any) -> None:
    payload = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    _atomic_write_bytes(target, payload)


def _encode_delta_record(doc_id: int, word_ids: list[int]) -> tuple[bytes, dict[int, tuple[int, list[int]]]]:
    """
    Build per-word (freq, [positions]) for one document and pack into a delta_log.bin record.
    """
    positions: dict[int, list[int]] = {}
    for pos, wid in enumerate(word_ids):
        positions.setdefault(wid, []).append(pos)

    out = bytearray(DELTA_DOC_HDR.pack(doc_id, len(positions)))
    term_map: dict[int, tuple[int, list[int]]] = {}

    for wid in sorted(positions):
        ps = positions[wid]
        freq = len(ps)
        term_map[wid] = (freq, ps)
        out += POSTING_HDR.pack(wid, freq, freq)
        if ps:
            out += struct.pack(f"<{freq}H", *ps)

    return bytes(out), term_map


def _load_delta_log(log_path: Path) -> tuple[dict[int, list[tuple[int, int, list[int]]]], list[int]]:
    """
    Replay delta/delta_log.bin into:
      - postings_by_word: {word_id: [(doc_id, freq, [positions]), ...]}
      - doc_ids: list of doc_ids stored in the delta
    """
    postings_by_word: dict[int, list[tuple[int, int, list[int]]]] = {}
    doc_ids: list[int] = []

    if not log_path.exists():
        return postings_by_word, doc_ids

    data = log_path.read_bytes()
    pos = 0
    size = len(data)

    while pos < size:
        if pos + DELTA_DOC_HDR.size > size:
            raise EOFError(f"Truncated delta header in {log_path}")
        doc_id, n_terms = DELTA_DOC_HDR.unpack_from(data, pos)
        pos += DELTA_DOC_HDR.size
        doc_ids.append(doc_id)

        for _ in range(n_terms):
            wid, freq, n_pos = POSTING_HDR.unpack_from(data, pos)
            pos += POSTING_HDR.size
            if n_pos > 0:
                positions = list(struct.unpack_from(f"<{n_pos}H", data, pos))
                pos += 2 * n_pos
            else:
                positions = []
            postings_by_word.setdefault(wid, []).append((doc_id, freq, positions))

    return postings_by_word, doc_ids


class DeltaIndex:
    """
    Small file-backed delta inverted index for dynamically added papers.
    Thread-safe: uses an RLock so live searches never read half-written data.
    """

    def __init__(self, index_dir: str | Path) -> None:
        self.index_dir = Path(index_dir)
        self.lexicon_path = self.index_dir / "lexicon.json"
        self.forward_bin_path = self.index_dir / "forward.bin"
        self.forward_offsets_path = self.index_dir / "forward.offsets"
        self.metadata_path = self.index_dir / "metadata.jsonl"
        self.metadata_offsets_path = self.index_dir / "metadata.offsets"
        self.docmap_path = self.index_dir / "docmap.json"

        self.delta_dir = self.index_dir / DELTA_DIR_NAME
        self.delta_log_path = self.delta_dir / DELTA_LOG_FILE

        for required in (self.lexicon_path, self.forward_bin_path, self.forward_offsets_path):
            if not required.exists():
                raise FileNotFoundError(f"Missing required index file: {required}")

        self._lock = threading.RLock()
        self._lexicon: dict[str, int] = {}
        self._postings: dict[int, list[tuple[int, int, list[int]]]] = {}
        self._delta_doc_ids: list[int] = []
        self._num_docs: int = 0
        self._next_word_id: int = 0

        self.reload()

    def reload(self) -> None:
        """Load lexicon, forward doc count, and any existing delta_log.bin from disk."""
        with self._lock:
            with open(self.lexicon_path, "r", encoding="utf-8") as f:
                self._lexicon = json.load(f)
            self._next_word_id = (max(self._lexicon.values()) + 1) if self._lexicon else 0

            offsets_size = self.forward_offsets_path.stat().st_size
            if offsets_size < FWD_OFFSET_STRUCT.size or offsets_size % FWD_OFFSET_STRUCT.size != 0:
                raise ValueError(f"Invalid forward.offsets size: {offsets_size}")
            self._num_docs = (offsets_size // FWD_OFFSET_STRUCT.size) - 1

            self._postings, self._delta_doc_ids = _load_delta_log(self.delta_log_path)

    @property
    def num_docs(self) -> int:
        with self._lock:
            return self._num_docs

    @property
    def num_words(self) -> int:
        with self._lock:
            return self._next_word_id

    @property
    def delta_doc_count(self) -> int:
        with self._lock:
            return len(self._delta_doc_ids)

    def get_word_id(self, word: str) -> Optional[int]:
        with self._lock:
            return self._lexicon.get(word)

    def n_docs(self, word_id: int) -> int:
        """Number of delta documents containing word_id."""
        with self._lock:
            entries = self._postings.get(word_id)
            return len(entries) if entries is not None else 0

    def get_postings(self, word_id: int) -> list[tuple[int, int, list[int]]]:
        """Return delta postings [(doc_id, freq, [positions])] sorted by doc_id."""
        with self._lock:
            entries = self._postings.get(word_id)
            if not entries:
                return []
            # Return shallow copies so callers cannot mutate our in-RAM index
            return [(doc_id, freq, list(positions)) for doc_id, freq, positions in entries]

    def _rebuild_metadata_offsets(self) -> bytes:
        """Scan metadata.jsonl in binary mode to build exact (num_docs + 1) x u64 offsets."""
        offsets = [0]
        with open(self.metadata_path, "rb") as f:
            while f.readline():
                offsets.append(f.tell())
        return struct.pack(f"<{len(offsets)}Q", *offsets)

    def _append_metadata(self, doc_id: int, record: dict[str, Any]) -> None:
        """
        Append one UTF-8 JSON line to metadata.jsonl in binary mode (matching
        MetadataWriter) and atomically update metadata.offsets and docmap.json.
        """
        old_file_size = self.metadata_path.stat().st_size if self.metadata_path.exists() else 0
        line_bytes = (json.dumps(record, ensure_ascii=False) + "\n").encode("utf-8")

        with open(self.metadata_path, "ab") as f:
            f.write(line_bytes)
            f.flush()
        new_end_offset = self.metadata_path.stat().st_size

        # Keep metadata.offsets in sync so read_metadata(jsonl_file, offsets, doc_id) works
        if self.metadata_offsets_path.exists():
            old_meta_offsets = self.metadata_offsets_path.read_bytes()
            last_recorded = (
                FWD_OFFSET_STRUCT.unpack_from(
                    old_meta_offsets, len(old_meta_offsets) - FWD_OFFSET_STRUCT.size
                )[0]
                if len(old_meta_offsets) >= FWD_OFFSET_STRUCT.size
                else -1
            )
            if last_recorded == old_file_size:
                # Fast O(1) path: offsets match metadata.jsonl byte-for-byte
                new_meta_offsets = old_meta_offsets + FWD_OFFSET_STRUCT.pack(new_end_offset)
            else:
                # Auto-resync if line endings shifted (e.g., Git CRLF conversion on Windows)
                new_meta_offsets = self._rebuild_metadata_offsets()
            _atomic_write_bytes(self.metadata_offsets_path, new_meta_offsets)

        # Keep docmap.json in sync if present
        if self.docmap_path.exists():
            with open(self.docmap_path, "r", encoding="utf-8") as f:
                docmap = json.load(f)
            if isinstance(docmap, list):
                docmap.append(record["id"])
            elif isinstance(docmap, dict):
                docmap[str(doc_id)] = record["id"]
            _atomic_write_json(self.docmap_path, docmap)

    def add_paper(
        self,
        title: str,
        abstract: str,
        authors: str = "",
        *,
        categories: str = "",
        update_date: str = "",
        journal_ref: str = "",
        versions_count: int = 1,
        arxiv_id: str = "",
    ) -> int:
        """
        Append a new paper to the forward index, metadata.jsonl, lexicon.json (if new words),
        and the delta inverted index. Returns the newly assigned integer doc_id.
        """
        title = (title or "").strip()
        abstract = (abstract or "").strip()
        if not title and not abstract:
            raise ValueError("Paper must have at least a non-empty title or abstract.")

        tokens, title_len = tokenize_doc(title, abstract)

        with self._lock:
            new_doc_id = self._num_docs

            # 1. Map tokens to word_ids; register any unseen words in lexicon.json
            word_ids: list[int] = []
            lexicon_changed = False
            for tok in tokens:
                wid = self._lexicon.get(tok)
                if wid is None:
                    wid = self._next_word_id
                    self._lexicon[tok] = wid
                    self._next_word_id += 1
                    lexicon_changed = True
                word_ids.append(wid)

            if lexicon_changed:
                _atomic_write_json(self.lexicon_path, self._lexicon)

            # 2. Append encoded doc to forward.bin and atomically update forward.offsets
            encoded_fwd = encode_doc(new_doc_id, word_ids, title_len)
            with open(self.forward_bin_path, "ab") as fwd_f:
                fwd_f.write(encoded_fwd)
                fwd_f.flush()
                new_end_offset = fwd_f.tell()

            old_offsets = self.forward_offsets_path.read_bytes()
            new_offsets = old_offsets + FWD_OFFSET_STRUCT.pack(new_end_offset)
            _atomic_write_bytes(self.forward_offsets_path, new_offsets)

            # 3. Append metadata record (matches both Phase 2 metadata.jsonl & Phase 4 /paper/{id})
            assigned_arxiv_id = arxiv_id or f"user.{new_doc_id}"
            assigned_date = update_date or date.today().isoformat()
            meta_record = {
                "id": assigned_arxiv_id,
                "title": title,
                "authors": authors or "Unknown",
                "categories": categories,
                "journal_ref": journal_ref,
                "update_date": assigned_date,
                "versions": versions_count,
                "abstract": abstract,
            }
            self._append_metadata(new_doc_id, meta_record)

            # 4. Append delta postings record to delta/delta_log.bin and update RAM
            self.delta_dir.mkdir(parents=True, exist_ok=True)
            encoded_delta, term_map = _encode_delta_record(new_doc_id, word_ids)
            with open(self.delta_log_path, "ab") as log_f:
                log_f.write(encoded_delta)
                log_f.flush()

            for wid, (freq, ps) in term_map.items():
                self._postings.setdefault(wid, []).append((new_doc_id, freq, ps))

            self._delta_doc_ids.append(new_doc_id)
            self._num_docs += 1
            return new_doc_id

    def add_from_json(self, source: str | Path | dict[str, Any]) -> int:
        """Add a paper from an arXiv-style JSON dict or path to a .json file."""
        if isinstance(source, dict):
            data = source
        else:
            data = json.loads(Path(source).read_text(encoding="utf-8"))

        versions = data.get("versions")
        if isinstance(versions, list):
            versions_count = len(versions)
        elif isinstance(versions, int):
            versions_count = versions
        else:
            versions_count = int(data.get("versions_count", 1))
        return self.add_paper(
            title=data.get("title", ""),
            abstract=data.get("abstract", ""),
            authors=data.get("authors", ""),
            categories=data.get("categories", ""),
            update_date=data.get("update_date", ""),
            journal_ref=data.get("journal-ref") or data.get("journal_ref") or "",
            versions_count=versions_count,
            arxiv_id=str(data.get("id") or data.get("arxiv_id") or ""),
        )

    def add_from_text(
        self,
        source: str | Path,
        *,
        title: Optional[str] = None,
        authors: str = "",
    ) -> int:
        """
        Add a paper from a plain-text file (or raw string).
        If title is omitted, use the first non-empty line as title and the rest as abstract.
        """
        path = Path(source)
        raw_text = path.read_text(encoding="utf-8") if path.exists() else str(source)
        lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
        if not lines:
            raise ValueError("Text input is empty.")

        if title is not None:
            paper_title = title
            paper_abstract = "\n".join(lines)
        elif len(lines) == 1:
            paper_title = lines[0]
            paper_abstract = ""
        else:
            paper_title = lines[0]
            paper_abstract = " ".join(lines[1:])

        return self.add_paper(title=paper_title, abstract=paper_abstract, authors=authors)


class CombinedBarrelStore:
    """
    Drop-in replacement for BarrelStore that transparently merges the results from
    the main barrels and the dynamic DeltaIndex.

    ranking/API code can call get_postings(word_id), n_docs(word_id),
    and add_paper(...) on this single object.
    """

    def __init__(
        self,
        index_dir: str | Path,
        max_cache_bytes: int = 256 * 1024 * 1024,
    ) -> None:
        self.index_dir = Path(index_dir)
        self.max_cache_bytes = max_cache_bytes
        self._lock = threading.RLock()
        self.barrels = BarrelStore(self.index_dir, max_cache_bytes=max_cache_bytes)
        self.delta = DeltaIndex(self.index_dir)

    @property
    def num_words(self) -> int:
        with self._lock:
            return max(self.barrels.num_words, self.delta.num_words)

    @property
    def num_docs(self) -> int:
        return self.delta.num_docs

    def n_docs(self, word_id: int) -> int:
        """Total document frequency across main barrels + delta (no disk read)."""
        with self._lock:
            total_words = self.num_words
            if word_id < 0 or word_id >= total_words:
                raise IndexError(f"word_id {word_id} out of range (0..{total_words - 1})")
            main_count = self.barrels.n_docs(word_id) if word_id < self.barrels.num_words else 0
            return main_count + self.delta.n_docs(word_id)

    def get_postings(self, word_id: int) -> list[tuple[int, int, list[int]]]:
        """
        Return merged [(doc_id, freq, [positions])] sorted by doc_id across
        main barrels + delta.
        """
        with self._lock:
            total_words = self.num_words
            if word_id < 0 or word_id >= total_words:
                raise IndexError(f"word_id {word_id} out of range (0..{total_words - 1})")

            main_postings = (
                self.barrels.get_postings(word_id)
                if word_id < self.barrels.num_words
                else []
            )
            delta_postings = self.delta.get_postings(word_id)

            if not delta_postings:
                return main_postings
            if not main_postings:
                return delta_postings

            # Delta doc_ids are strictly larger than main doc_ids, so concat preserves sort order
            return main_postings + delta_postings

    def add_paper(self, title: str, abstract: str, authors: str = "", **kwargs: Any) -> int:
        """Add a paper dynamically; immediately searchable through get_postings()."""
        with self._lock:
            return self.delta.add_paper(title, abstract, authors, **kwargs)

    def add_from_json(self, source: str | Path | dict[str, Any]) -> int:
        with self._lock:
            return self.delta.add_from_json(source)

    def add_from_text(self, source: str | Path, **kwargs: Any) -> int:
        with self._lock:
            return self.delta.add_from_text(source, **kwargs)

    def search_and(self, query: str) -> list[int]:
        """
        Simple rarest-word-first boolean AND search across barrels + delta.
        Useful for standalone testing and verification before ranking is wired in.
        """
        tokens, _ = tokenize_doc(query, "")
        if not tokens:
            return []

        with self._lock:
            wids: list[int] = []
            seen: set[int] = set()
            for tok in tokens:
                wid = self.delta.get_word_id(tok)
                if wid is None:
                    return []
                if wid not in seen:
                    seen.add(wid)
                    wids.append(wid)

            # Intersect starting from the rarest word to keep multi-word queries fast
            wids.sort(key=self.n_docs)
            result_ids: Optional[list[int]] = None

            for wid in wids:
                posting_ids = [p[0] for p in self.get_postings(wid)]
                if result_ids is None:
                    result_ids = posting_ids
                else:
                    # Two-pointer sorted list intersection: O(len(A) + len(B))
                    i = j = 0
                    merged: list[int] = []
                    while i < len(result_ids) and j < len(posting_ids):
                        a, b = result_ids[i], posting_ids[j]
                        if a == b:
                            merged.append(a)
                            i += 1
                            j += 1
                        elif a < b:
                            i += 1
                        else:
                            j += 1
                    result_ids = merged
                if not result_ids:
                    return []

            return result_ids or []

    def merge_to_main(self, target_bytes: int = 8 * 1024 * 1024) -> MergeStats:
        """Fold the delta into inverted.bin + barrels and reload cleanly."""
        with self._lock:
            stats = merge_delta(self.index_dir, target_bytes=target_bytes)
            self.barrels.close()
            self.barrels = BarrelStore(self.index_dir, max_cache_bytes=self.max_cache_bytes)
            self.delta.reload()
            return stats

    def stats(self) -> dict[str, int]:
        with self._lock:
            out = self.barrels.stats()
            out["delta_docs"] = self.delta.delta_doc_count
            out["total_words"] = self.num_words
            return out

    def close(self) -> None:
        with self._lock:
            self.barrels.close()

    def __enter__(self) -> "CombinedBarrelStore":
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.close()


def merge_delta(
    index_dir: str | Path,
    target_bytes: int = 8 * 1024 * 1024,
) -> MergeStats:
    """
    Fold <index_dir>/delta/delta_log.bin into <index_dir>/inverted.bin,
    <index_dir>/inverted.offsets, and rebuild <index_dir>/barrels/.

    Stream one word at a time so RAM usage stays minimal,
    and write temp files before swapping them atomically with os.replace().
    """
    start_time = time.perf_counter()
    idx_dir = Path(index_dir)

    inv_bin_path = idx_dir / "inverted.bin"
    inv_offsets_path = idx_dir / "inverted.offsets"
    lexicon_path = idx_dir / "lexicon.json"
    delta_log_path = idx_dir / DELTA_DIR_NAME / DELTA_LOG_FILE

    postings_by_word, delta_doc_ids = _load_delta_log(delta_log_path)
    if not delta_doc_ids:
        with open(lexicon_path, "r", encoding="utf-8") as f:
            lex = json.load(f)
        total_words = (max(lex.values()) + 1) if lex else 0
        barrels_count = len(list((idx_dir / "barrels").glob("barrel_*.bin")))
        return MergeStats(
            merged_docs=0,
            total_words=total_words,
            num_barrels=barrels_count,
            elapsed_seconds=time.perf_counter() - start_time,
        )

    # Determine final word count (cover both old words and newly added lexicon words)
    old_offsets_size = inv_offsets_path.stat().st_size
    old_num_words = old_offsets_size // INV_OFFSET_ENTRY.size

    with open(lexicon_path, "r", encoding="utf-8") as f:
        lexicon = json.load(f)
    lex_words = (max(lexicon.values()) + 1) if lexicon else 0
    max_delta_wid = (max(postings_by_word.keys()) + 1) if postings_by_word else 0
    total_words = max(old_num_words, lex_words, max_delta_wid)

    tmp_bin_path = idx_dir / "inverted.bin.tmp"
    tmp_offsets_path = idx_dir / "inverted.offsets.tmp"

    # Stream old inverted.bin + delta postings into temp files one word at a time
    with (
        open(inv_bin_path, "rb") as old_bin,
        open(inv_offsets_path, "rb") as old_off,
        open(tmp_bin_path, "wb") as new_bin,
        open(tmp_offsets_path, "wb") as new_off,
    ):
        for wid in range(total_words):
            old_n_docs = 0
            old_body = b""

            if wid < old_num_words:
                entry_bytes = old_off.read(INV_OFFSET_ENTRY.size)
                src_offset, src_len = INV_OFFSET_ENTRY.unpack(entry_bytes)
                old_bin.seek(src_offset)
                raw = old_bin.read(src_len)
                if len(raw) != src_len:
                    raise EOFError(f"Truncated inverted.bin at word_id={wid}")
                (old_n_docs,) = WORD_HDR.unpack_from(raw, 0)
                old_body = raw[WORD_HDR.size :]

            delta_list = postings_by_word.get(wid)
            delta_body = bytearray()
            delta_n_docs = 0

            if delta_list:
                delta_n_docs = len(delta_list)
                for doc_id, freq, positions in delta_list:
                    n_pos = len(positions)
                    delta_body += POSTING_HDR.pack(doc_id, freq, n_pos)
                    if n_pos > 0:
                        delta_body += struct.pack(f"<{n_pos}H", *positions)

            entry_start = new_bin.tell()
            new_bin.write(WORD_HDR.pack(old_n_docs + delta_n_docs))
            if old_body:
                new_bin.write(old_body)
            if delta_body:
                new_bin.write(delta_body)
            entry_len = new_bin.tell() - entry_start

            new_off.write(INV_OFFSET_ENTRY.pack(entry_start, entry_len))

    # Atomically swap new inverted index files in place (all file handles are closed above)
    os.replace(tmp_bin_path, inv_bin_path)
    os.replace(tmp_offsets_path, inv_offsets_path)

    # Rebuild size-balanced barrels from the newly merged inverted index
    barrel_stats = build_barrels(idx_dir, target_bytes=target_bytes)

    # Clear delta log only AFTER barrels are rebuilt successfully
    if delta_log_path.exists():
        delta_log_path.unlink()

    return MergeStats(
        merged_docs=len(delta_doc_ids),
        total_words=total_words,
        num_barrels=barrel_stats.num_barrels,
        elapsed_seconds=time.perf_counter() - start_time,
    )