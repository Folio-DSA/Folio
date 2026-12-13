"""
Document Vectors Builder & Disk-Backed Store.

Build and read L2-normalized average GloVe document vectors stored as plain files:
  - <index_dir>/doc_vectors.bin     : little-endian float32 vectors, dim floats per doc
  - <index_dir>/doc_vectors.offsets : (num_docs + 1) x u64 little-endian byte offsets
  - <index_dir>/vectors_meta.json   : dim, num_docs, dtype, normalized flag

Readable in O(1) per document or streamed in small chunks without loading
doc_vectors.bin into RAM.
"""

from dataclasses import dataclass
import json
import os
from pathlib import Path
import struct
import time
from typing import Iterator, Optional

import numpy as np

from engine.indexing.forward_index import iter_docs

VEC_BIN_FILE = "doc_vectors.bin"
VEC_OFFSETS_FILE = "doc_vectors.offsets"
VEC_META_FILE = "vectors_meta.json"

OFFSET_STRUCT = struct.Struct("<Q")        # 8-byte u64 offset
OFFSET_PAIR_STRUCT = struct.Struct("<QQ")  # 16 bytes: (start_byte, end_byte)


@dataclass(slots=True)
class VectorBuildStats:
    """Summary returned by build_doc_vectors() for CLI output and benchmarks."""
    num_docs: int
    dim: int
    vocab_matched: int
    vocab_total: int
    zero_vector_docs: int
    bin_size_bytes: int
    offsets_size_bytes: int
    elapsed_seconds: float


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    tmp_path = target.with_name(target.name + ".tmp")
    with open(tmp_path, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp_path, target)


def load_glove_subset(
    glove_path: str | Path,
    lexicon: dict[str, int],
) -> tuple[dict[int, np.ndarray], int]:
    """
    Stream a pre-trained GloVe .txt file line by line and keep ONLY vectors for
    words present in `lexicon`.

    Returns:
      - word_vectors: {word_id: float32 np.ndarray of shape (dim,)}
      - dim: vector dimensionality inferred from the file
    """
    path = Path(glove_path)
    if not path.exists():
        raise FileNotFoundError(f"Missing GloVe file: {path}")

    word_vectors: dict[int, np.ndarray] = {}
    dim: Optional[int] = None

    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            # Split only once first so we skip non-lexicon words without parsing floats
            parts = line.rstrip().split(" ", 1)
            if len(parts) != 2:
                continue
            word, vec_str = parts

            # Infer dimensionality from the first valid line even if that word isn't in lexicon
            if dim is None:
                first_vec = np.fromstring(vec_str, sep=" ", dtype=np.float32)
                if first_vec.size == 0:
                    continue
                dim = int(first_vec.size)
                wid = lexicon.get(word)
                if wid is not None:
                    word_vectors[wid] = first_vec
                continue

            wid = lexicon.get(word)
            if wid is None:
                continue

            vec = np.fromstring(vec_str, sep=" ", dtype=np.float32)
            if vec.size == dim:
                word_vectors[wid] = vec

    if dim is None:
        raise ValueError(f"Could not read any valid vectors from {path}")

    return word_vectors, dim


def embed_word_weights(
    weighted_terms: list[tuple[int, float]],
    word_vectors: dict[int, np.ndarray],
    dim: int,
) -> np.ndarray:
    """
    Compute the L2-normalized weighted average of GloVe vectors for a document.
    Returns a float32 zero vector if none of the document's words are in GloVe.
    """
    acc = np.zeros(dim, dtype=np.float64)
    total_weight = 0.0

    for wid, weight in weighted_terms:
        vec = word_vectors.get(wid)
        if vec is not None and weight > 0.0:
            acc += vec * weight
            total_weight += weight

    if total_weight == 0.0:
        return np.zeros(dim, dtype=np.float32)

    acc /= total_weight
    norm = float(np.linalg.norm(acc))
    if norm > 0.0:
        acc /= norm
    return acc.astype("<f4", copy=False)


def build_doc_vectors(
    index_dir: str | Path,
    glove_path: str | Path,
    *,
    title_weight: float = 1.0,
) -> VectorBuildStats:
    """
    Stream <index_dir>/forward.bin, average each paper's GloVe word vectors into
    one unit-normalized float32 vector, and write doc_vectors.bin + doc_vectors.offsets.

    Parameters
    ----------
    index_dir    : Directory containing lexicon.json, forward.bin, forward.offsets
    glove_path   : Path to pre-trained GloVe text file (e.g. glove.6B.100d.txt)
    title_weight : Multiplier applied to title term frequency (1.0 = plain word average)
    """
    if title_weight <= 0.0:
        raise ValueError("title_weight must be positive.")

    start_time = time.perf_counter()
    idx_dir = Path(index_dir)

    lexicon_path = idx_dir / "lexicon.json"
    fwd_bin_path = idx_dir / "forward.bin"
    fwd_offsets_path = idx_dir / "forward.offsets"

    for required in (lexicon_path, fwd_bin_path, fwd_offsets_path):
        if not required.exists():
            raise FileNotFoundError(f"Missing required index file: {required}")

    with open(lexicon_path, "r", encoding="utf-8") as f:
        lexicon: dict[str, int] = json.load(f)

    # 1. Load only the GloVe vectors that appear in our lexicon
    word_vectors, dim = load_glove_subset(glove_path, lexicon)

    bin_path = idx_dir / VEC_BIN_FILE
    offsets_path = idx_dir / VEC_OFFSETS_FILE
    meta_path = idx_dir / VEC_META_FILE

    tmp_bin_path = idx_dir / (VEC_BIN_FILE + ".tmp")
    offsets: list[int] = [0]
    num_docs = 0
    zero_vector_docs = 0

    # 2. Stream forward.bin one document at a time and write vectors directly to disk
    with open(tmp_bin_path, "wb") as out_f:
        for doc in iter_docs(str(fwd_bin_path), str(fwd_offsets_path)):
            weighted_terms = [
                (wid, (tf_title * title_weight) + tf_abs)
                for wid, tf_title, tf_abs, _ in doc["terms"]
            ]
            vec = embed_word_weights(weighted_terms, word_vectors, dim)
            if not np.any(vec):
                zero_vector_docs += 1

            out_f.write(vec.astype("<f4", copy=False).tobytes())
            offsets.append(out_f.tell())
            num_docs += 1

    # 3. Atomically finalize binary, offsets, and metadata files
    os.replace(tmp_bin_path, bin_path)
    _atomic_write_bytes(offsets_path, struct.pack(f"<{len(offsets)}Q", *offsets))

    meta = {
        "num_docs": num_docs,
        "dim": dim,
        "dtype": "<f4",
        "normalized": True,
        "title_weight": title_weight,
        "vocab_matched": len(word_vectors),
        "vocab_total": len(lexicon),
        "zero_vector_docs": zero_vector_docs,
    }
    _atomic_write_bytes(meta_path, json.dumps(meta, indent=2).encode("utf-8"))

    elapsed = time.perf_counter() - start_time
    return VectorBuildStats(
        num_docs=num_docs,
        dim=dim,
        vocab_matched=len(word_vectors),
        vocab_total=len(lexicon),
        zero_vector_docs=zero_vector_docs,
        bin_size_bytes=bin_path.stat().st_size,
        offsets_size_bytes=offsets_path.stat().st_size,
        elapsed_seconds=elapsed,
    )


class _TopKMinHeap:
    """
    Custom binary min-heap of size at most k storing (score, doc_id).
    Keeps the smallest score among the current top-k at index 0 so any better
    candidate replaces it in O(log k) time and O(k) memory.
    """

    def __init__(self, k: int) -> None:
        self.k = k
        self._data: list[tuple[float, int]] = []

    def _sift_up(self, idx: int) -> None:
        data = self._data
        while idx > 0:
            parent = (idx - 1) // 2
            if data[idx][0] < data[parent][0]:
                data[idx], data[parent] = data[parent], data[idx]
                idx = parent
            else:
                break

    def _sift_down(self, idx: int) -> None:
        data = self._data
        n = len(data)
        while True:
            left = 2 * idx + 1
            right = 2 * idx + 2
            smallest = idx
            if left < n and data[left][0] < data[smallest][0]:
                smallest = left
            if right < n and data[right][0] < data[smallest][0]:
                smallest = right
            if smallest == idx:
                break
            data[idx], data[smallest] = data[smallest], data[idx]
            idx = smallest

    def push(self, score: float, doc_id: int) -> None:
        if self.k <= 0:
            return
        if len(self._data) < self.k:
            self._data.append((score, doc_id))
            self._sift_up(len(self._data) - 1)
        elif score > self._data[0][0]:
            self._data[0] = (score, doc_id)
            self._sift_down(0)

    def sorted_results(self) -> list[tuple[int, float]]:
        """Return [(doc_id, score), ...] sorted by descending score (tie-break: lower doc_id)."""
        ordered = sorted(self._data, key=lambda pair: (-pair[0], pair[1]))
        return [(doc_id, float(score)) for score, doc_id in ordered]


class VectorStore:
    """
    Disk-backed reader for doc_vectors.bin + doc_vectors.offsets.
    Never loads the entire doc_vectors.bin matrix into RAM; supports O(1) single-doc
    reads, low-RAM chunked streaming, and cosine similarity top-k search.
    """

    def __init__(self, index_dir: str | Path) -> None:
        self.index_dir = Path(index_dir)
        self.bin_path = self.index_dir / VEC_BIN_FILE
        self.offsets_path = self.index_dir / VEC_OFFSETS_FILE
        self.meta_path = self.index_dir / VEC_META_FILE

        for required in (self.bin_path, self.offsets_path, self.meta_path):
            if not required.exists():
                raise FileNotFoundError(
                    f"Missing {required}. Run engine/scripts/build/build_vectors.py first."
                )

        meta = json.loads(self.meta_path.read_text(encoding="utf-8"))
        self._dim = int(meta["dim"])
        self._vec_bytes = self._dim * 4  # float32 = 4 bytes

        # Keep only the small offsets table in RAM (~480 KB for 60,000 docs)
        self._offsets_bytes = self.offsets_path.read_bytes()
        if (
            len(self._offsets_bytes) < OFFSET_STRUCT.size
            or len(self._offsets_bytes) % OFFSET_STRUCT.size != 0
        ):
            raise ValueError(f"Invalid {self.offsets_path} size.")

        self._num_docs = (len(self._offsets_bytes) // OFFSET_STRUCT.size) - 1
        self._bin_file = open(self.bin_path, "rb")
        self._closed = False

    @property
    def num_docs(self) -> int:
        return self._num_docs

    @property
    def dim(self) -> int:
        return self._dim

    def _ensure_open(self) -> None:
        if self._closed:
            raise ValueError("VectorStore is closed.")

    def _offset_pair(self, doc_id: int) -> tuple[int, int]:
        if doc_id < 0 or doc_id >= self._num_docs:
            raise IndexError(f"doc_id {doc_id} out of range (0..{self._num_docs - 1})")
        return OFFSET_PAIR_STRUCT.unpack_from(
            self._offsets_bytes, doc_id * OFFSET_STRUCT.size
        )

    def _single_offset(self, idx: int) -> int:
        return OFFSET_STRUCT.unpack_from(
            self._offsets_bytes, idx * OFFSET_STRUCT.size
        )[0]

    def get_vector(self, doc_id: int) -> np.ndarray:
        """Read a single document's float32 vector in O(1) via offsets."""
        self._ensure_open()
        start, end = self._offset_pair(doc_id)
        length = end - start
        if length == 0:
            return np.zeros(self._dim, dtype=np.float32)
        if length != self._vec_bytes:
            raise ValueError(
                f"doc_id {doc_id}: expected {self._vec_bytes} bytes, got {length}"
            )

        self._bin_file.seek(start)
        raw = self._bin_file.read(length)
        if len(raw) != length:
            raise EOFError(f"Truncated vector read for doc_id={doc_id}")
        return np.frombuffer(raw, dtype="<f4").copy()

    def iter_chunks(
        self,
        chunk_size: int = 4096,
    ) -> Iterator[tuple[int, np.ndarray]]:
        """
        Stream document vectors from disk in chunks of `chunk_size` rows.
        Yields (start_doc_id, float32 matrix of shape (batch_len, dim)).
        At chunk_size=4096 and dim=100, each chunk uses only ~1.6 MB of RAM.
        """
        self._ensure_open()
        if chunk_size <= 0:
            raise ValueError("chunk_size must be positive.")

        for start_doc in range(0, self._num_docs, chunk_size):
            end_doc = min(start_doc + chunk_size, self._num_docs)
            batch_len = end_doc - start_doc

            start_byte = self._single_offset(start_doc)
            end_byte = self._single_offset(end_doc)
            expected_bytes = batch_len * self._vec_bytes

            if end_byte - start_byte != expected_bytes:
                raise ValueError(
                    f"Non-uniform chunk byte size for docs {start_doc}..{end_doc}"
                )

            self._bin_file.seek(start_byte)
            raw = self._bin_file.read(expected_bytes)
            if len(raw) != expected_bytes:
                raise EOFError(f"Truncated vector chunk at doc {start_doc}")

            matrix = np.frombuffer(raw, dtype="<f4").reshape(batch_len, self._dim)
            yield start_doc, matrix

    def search_top_k(
        self,
        query_vec: np.ndarray,
        k: int = 10,
        *,
        chunk_size: int = 4096,
        min_score: float = 0.0,
    ) -> list[tuple[int, float]]:
        """
        Rank documents by cosine similarity against `query_vec` without loading
        doc_vectors.bin into RAM. Returns [(doc_id, score), ...] sorted descending.
        """
        self._ensure_open()
        if k <= 0 or self._num_docs == 0:
            return []

        q = np.asarray(query_vec, dtype=np.float32)
        if q.shape != (self._dim,):
            raise ValueError(f"Expected query_vec shape ({self._dim},), got {q.shape}")

        q_norm = float(np.linalg.norm(q))
        if q_norm == 0.0:
            return []
        q_unit = q / q_norm

        heap = _TopKMinHeap(k)

        for start_doc, chunk_mat in self.iter_chunks(chunk_size=chunk_size):
            # Stored doc vectors are already unit-normalized (or all-zeros), so
            # matrix-vector dot product equals exact cosine similarity for every doc.
            scores = chunk_mat @ q_unit

            # Fast pre-filter: only push scores above our threshold and current heap floor
            floor = heap._data[0][0] if len(heap._data) == k else min_score
            cutoff = max(min_score, floor)
            candidate_idxs = np.flatnonzero(scores > cutoff)

            for local_i in candidate_idxs:
                heap.push(float(scores[local_i]), start_doc + int(local_i))

        return heap.sorted_results()

    def append_vector(self, vec: np.ndarray) -> int:
        """
        Append one new paper's vector (for dynamic document addition) and update
        doc_vectors.offsets and vectors_meta.json atomically. Returns its doc_id.
        """
        self._ensure_open()
        v = np.asarray(vec, dtype=np.float32)
        if v.shape != (self._dim,):
            raise ValueError(f"Expected vector shape ({self._dim},), got {v.shape}")

        norm = float(np.linalg.norm(v))
        if norm > 0.0:
            v = v / norm
        raw_vec = v.astype("<f4", copy=False).tobytes()

        with open(self.bin_path, "ab") as f:
            f.write(raw_vec)
            f.flush()
            new_end_offset = f.tell()

        new_doc_id = self._num_docs
        self._offsets_bytes += OFFSET_STRUCT.pack(new_end_offset)
        _atomic_write_bytes(self.offsets_path, self._offsets_bytes)
        self._num_docs += 1

        meta = json.loads(self.meta_path.read_text(encoding="utf-8"))
        meta["num_docs"] = self._num_docs
        _atomic_write_bytes(self.meta_path, json.dumps(meta, indent=2).encode("utf-8"))
        return new_doc_id

    def close(self) -> None:
        if not self._closed:
            self._bin_file.close()
            self._offsets_bytes = b""
            self._closed = True

    def __enter__(self) -> "VectorStore":
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.close()