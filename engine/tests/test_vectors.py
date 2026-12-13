"""
Unit tests for Document Vectors (engine/vectors.py).
Uses a temporary synthetic GloVe file against a temp copy of data/indexes/mini so
the full test suite runs offline in < 1 second.
"""

import json
from pathlib import Path
import shutil
import tempfile

import numpy as np

from engine.indexing.forward_index import load_offsets, read_doc
from engine.semantic.vectors import VectorStore, build_doc_vectors


def run_tests() -> None:
    mini = Path(__file__).resolve().parents[2] / "data/indexes/mini"
    if not (mini / "forward.bin").exists():
        raise FileNotFoundError("data/indexes/mini/forward.bin is required for tests/test_vectors.py")

    with tempfile.TemporaryDirectory() as tmp_dir:
        work_dir = Path(tmp_dir)
        for name in ("lexicon.json", "forward.bin", "forward.offsets"):
            shutil.copy2(mini / name, work_dir / name)

        lexicon: dict[str, int] = json.loads(
            (work_dir / "lexicon.json").read_text(encoding="utf-8")
        )
        inv_lex = {wid: w for w, wid in lexicon.items()}

        # 1. Generate a deterministic 8-dimensional synthetic GloVe file
        #    Include ~60% of lexicon words + extra non-lexicon words to test filtering
        dim = 8
        rng = np.random.default_rng(42)
        synth_glove: dict[int, np.ndarray] = {}
        glove_path = work_dir / "fake_glove.8d.txt"

        with open(glove_path, "w", encoding="utf-8") as gf:
            # Noise words NOT in lexicon (must be ignored by load_glove_subset)
            for i in range(25):
                noise = rng.standard_normal(dim).astype(np.float32)
                gf.write(f"__nonlex_word_{i} " + " ".join(f"{x:.6f}" for x in noise) + "\n")

            for word, wid in lexicon.items():
                if wid % 5 != 0:  # Leave 20% out-of-vocabulary on purpose
                    v = rng.standard_normal(dim).astype(np.float32)
                    synth_glove[wid] = v
                    gf.write(f"{word} " + " ".join(f"{x:.6f}" for x in v) + "\n")

        # 2. Build doc_vectors.bin + doc_vectors.offsets
        stats = build_doc_vectors(work_dir, glove_path, title_weight=1.0)
        assert stats.dim == dim
        assert stats.vocab_matched == len(synth_glove)
        assert stats.bin_size_bytes == stats.num_docs * dim * 4
        assert stats.offsets_size_bytes == (stats.num_docs + 1) * 8

        # 3. Verify VectorStore random access, exact math, chunk streaming, and top-k search
        fwd_offsets = load_offsets(str(work_dir / "forward.offsets"))
        with open(work_dir / "forward.bin", "rb") as fwd_f, VectorStore(work_dir) as store:
            assert store.num_docs == stats.num_docs
            assert store.dim == dim

            # Test A: Exact mathematical average + L2 normalization on first 15 docs
            for doc_id in range(min(15, store.num_docs)):
                doc = read_doc(fwd_f, fwd_offsets, doc_id)
                expected_sum = np.zeros(dim, dtype=np.float64)
                total_w = 0.0
                for wid, tf_t, tf_a, _ in doc["terms"]:
                    if wid in synth_glove:
                        w = float(tf_t + tf_a)
                        expected_sum += synth_glove[wid] * w
                        total_w += w

                if total_w > 0:
                    expected = expected_sum / total_w
                    expected /= np.linalg.norm(expected)
                    expected = expected.astype(np.float32)
                else:
                    expected = np.zeros(dim, dtype=np.float32)

                got = store.get_vector(doc_id)
                assert np.allclose(got, expected, atol=1e-5), f"Vector mismatch on doc {doc_id}"

            # Test B: Invalid doc_id raises IndexError
            for bad_id in (-1, store.num_docs, store.num_docs + 5):
                try:
                    store.get_vector(bad_id)
                    raise AssertionError(f"Expected IndexError for doc_id={bad_id}")
                except IndexError:
                    pass

            # Test C: Chunk streaming matches get_vector() for EVERY doc
            all_vecs = np.zeros((store.num_docs, dim), dtype=np.float32)
            seen = 0
            for start_id, chunk in store.iter_chunks(chunk_size=17):
                for offset_i in range(chunk.shape[0]):
                    doc_id = start_id + offset_i
                    assert np.array_equal(chunk[offset_i], store.get_vector(doc_id))
                    all_vecs[doc_id] = chunk[offset_i]
                    seen += 1
            assert seen == store.num_docs

            # Test D: search_top_k() matches brute-force cosine similarity ranking
            query_vec = rng.standard_normal(dim).astype(np.float32)
            q_unit = query_vec / np.linalg.norm(query_vec)
            brute_scores = all_vecs @ q_unit
            top_indices = np.argsort(-brute_scores)[:10]
            expected_top = [
                (int(i), float(brute_scores[i]))
                for i in top_indices
                if brute_scores[i] > 0.0
            ]

            got_top = store.search_top_k(query_vec, k=10, chunk_size=19)
            assert [d for d, _ in got_top] == [d for d, _ in expected_top], (
                f"Top-k ID mismatch: got {got_top}, expected {expected_top}"
            )
            for (_, g_score), (_, e_score) in zip(got_top, expected_top):
                assert abs(g_score - e_score) < 1e-5

            # Test E: Zero query vector returns empty list cleanly
            assert store.search_top_k(np.zeros(dim, dtype=np.float32), k=5) == []

            # Test F: append_vector() adds a dynamic paper vector searchable immediately
            special_vec = np.array([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], dtype=np.float32)
            new_doc_id = store.append_vector(special_vec * 5.0)  # Intentionally unnormalized
            assert new_doc_id == stats.num_docs
            assert np.allclose(store.get_vector(new_doc_id), special_vec, atol=1e-6)
            top1 = store.search_top_k(special_vec, k=1, chunk_size=19)
            assert top1[0][0] == new_doc_id and abs(top1[0][1] - 1.0) < 1e-5

        print(
            f"ALL VECTOR TESTS PASSED: {stats.num_docs} docs ({dim}d), "
            f"exact averaging + L2 norm + chunk streaming + top-k heap + append verified "
            f"(sample word: {inv_lex.get(1, 'n/a')})."
        )


if __name__ == "__main__":
    run_tests()