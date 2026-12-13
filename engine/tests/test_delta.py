"""
Unit tests for Dynamic Addition (engine/delta.py).
Runs inside a temporary copy of data/indexes/mini so real index files are never modified.
"""

import json
from pathlib import Path
import shutil
import tempfile
import time
from engine.indexing.forward_index import load_offsets
from engine.indexing.metadata import read_metadata

from engine.indexing.barrels import BarrelStore, build_barrels
from engine.indexing.delta import CombinedBarrelStore, merge_delta
from engine.verify import PostingsReader, check_index


def _copy_mini_index(dest: Path) -> None:
    mini = Path(__file__).resolve().parents[2] / "data/indexes/mini"
    if not (mini / "inverted.bin").exists():
        raise FileNotFoundError("data/indexes/mini is required to run tests/test_delta.py")

    for name in (
        "lexicon.json",
        "forward.bin",
        "forward.offsets",
        "inverted.bin",
        "inverted.offsets",
        "metadata.jsonl",
        "metadata.offsets",
        "docmap.json",
    ):
        src = mini / name
        if src.exists():
            shutil.copy2(src, dest / name)


def run_tests() -> None:
    with tempfile.TemporaryDirectory() as tmp_dir:
        work_dir = Path(tmp_dir)
        _copy_mini_index(work_dir)

        # Build multi-barrel layout (~32 KB per barrel)
        build_barrels(work_dir, target_bytes=32 * 1024)

        # Pick an existing word from lexicon.json so we test main + delta merging
        lexicon = json.loads((work_dir / "lexicon.json").read_text(encoding="utf-8"))
        existing_word = next(iter(lexicon.keys()))
        existing_wid = lexicon[existing_word]

        with CombinedBarrelStore(work_dir) as store:
            initial_docs = store.num_docs
            initial_freq = store.n_docs(existing_wid)

            # --- Test 1: Manual add_paper with both an existing word & a brand-new word ---
            t0 = time.perf_counter()
            new_id_1 = store.add_paper(
                title=f"Xylophotonics study of {existing_word}",
                abstract="Novel xylophotonics experiment using quantum waveguides.",
                authors="Salman Javed",
            )
            add_elapsed = time.perf_counter() - t0
            assert new_id_1 == initial_docs
            assert add_elapsed < 5.0, f"add_paper took too long: {add_elapsed:.2f}s"

            # Must be searchable IMMEDIATELY
            assert store.n_docs(existing_wid) == initial_freq + 1
            assert new_id_1 in store.search_and("xylophotonics")
            assert new_id_1 in store.search_and(f"xylophotonics {existing_word}")

            # Verify postings remain strictly sorted by doc_id
            merged_postings = store.get_postings(existing_wid)
            doc_ids = [p[0] for p in merged_postings]
            assert doc_ids == sorted(set(doc_ids))
            assert doc_ids[-1] == new_id_1

            # --- Test 2: Multi-format support (JSON dict + plain-text file) ---
            new_id_2 = store.add_from_json(
                {
                    "title": "Hypergraviton lattice simulations",
                    "abstract": f"Extended {existing_word} analysis for hypergraviton fields.",
                    "authors": "Group 17",
                    "categories": "hep-th",
                    "update_date": "2026-12-10",
                }
            )
            assert new_id_2 == initial_docs + 1
            assert new_id_2 in store.search_and("hypergraviton")

            txt_file = work_dir / "sample_upload.txt"
            txt_file.write_text(
                "Zetaphotonics plain text paper\nTesting plain text upload ingestion.\n",
                encoding="utf-8",
            )
            new_id_3 = store.add_from_text(txt_file, authors="Group 17")
            assert new_id_3 == initial_docs + 2
            assert new_id_3 in store.search_and("zetaphotonics")

            assert store.stats()["delta_docs"] == 3

        # --- Test 3: Persistence across restart (reopen fresh CombinedBarrelStore) ---
        with CombinedBarrelStore(work_dir) as reopened:
            assert reopened.stats()["delta_docs"] == 3
            assert reopened.search_and("xylophotonics") == [new_id_1]
            assert reopened.search_and("hypergraviton") == [new_id_2]
            assert reopened.search_and("zetaphotonics") == [new_id_3]

        # --- Test 4: Fold delta into main inverted.bin + barrels ---
        m_stats = merge_delta(work_dir, target_bytes=32 * 1024)
        assert m_stats.merged_docs == 3

        # Now pure BarrelStore (zero delta) must contain all 3 new papers!
        updated_lex = json.loads((work_dir / "lexicon.json").read_text(encoding="utf-8"))
        with BarrelStore(work_dir) as pure_barrels:
            pr = PostingsReader(str(work_dir / "inverted"))
            try:
                for unique_word, expected_id in [
                    ("xylophotonics", new_id_1),
                    ("hypergraviton", new_id_2),
                    ("zetaphotonics", new_id_3),
                ]:
                    wid = updated_lex[unique_word]
                    postings = pure_barrels.get_postings(wid)
                    assert [p[0] for p in postings] == [expected_id]
                    assert postings == pr.get(wid)

                # Existing word postings in barrels must match merged inverted.bin
                assert pure_barrels.get_postings(existing_wid) == pr.get(existing_wid)
            finally:
                pr.close()

        # --- Test 5: Full forward/inverted/metadata consistency check via verify.py ---
        errors = check_index(str(work_dir), n_docs=50, n_words=100, n_queries=15)
        assert errors == [], f"check_index failed after merge: {errors}"

        # --- Test 6: Verify metadata.offsets + read_metadata() work for newly added papers ---
        if (work_dir / "metadata.offsets").exists():
            meta_offsets = load_offsets(str(work_dir / "metadata.offsets"))
            with open(work_dir / "metadata.jsonl", "rb") as mf:
                rec1 = read_metadata(mf, meta_offsets, new_id_1)
                rec2 = read_metadata(mf, meta_offsets, new_id_2)
                rec3 = read_metadata(mf, meta_offsets, new_id_3)
            assert rec1["authors"] == "Salman Javed"
            assert "Xylophotonics" in rec1["title"]
            assert rec2["categories"] == "hep-th"
            assert "Zetaphotonics" in rec3["title"]

        print(
            f"ALL DELTA TESTS PASSED: added 3 papers (manual/JSON/text in {add_elapsed*1000:.1f} ms), "
            f"verified immediate search + restart persistence + merge + check_index consistency."
        )


if __name__ == "__main__":
    run_tests()