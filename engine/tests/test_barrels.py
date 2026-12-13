"""
Unit tests for Barrels (engine/barrels.py).
Compares BarrelStore directly against engine/verify.py PostingsReader.
"""

import json
from pathlib import Path
import random
import shutil
import tempfile

from engine.indexing.barrels import BARRELS_META_FILE, BarrelStore, build_barrels
from engine.verify import PostingsReader


def test_parity_and_lru_on_mini() -> None:
    mini_dir = Path(__file__).resolve().parents[2] / "data/indexes/mini"
    if not (mini_dir / "inverted.bin").exists():
        raise FileNotFoundError(
            "data/indexes/mini/inverted.bin not found. Run against your mini index first."
        )

    # Copy inverted.bin + inverted.offsets into a temp dir so we can test with small barrels
    with tempfile.TemporaryDirectory() as tmp_dir:
        work_dir = Path(tmp_dir)
        shutil.copy2(mini_dir / "inverted.bin", work_dir / "inverted.bin")
        shutil.copy2(mini_dir / "inverted.offsets", work_dir / "inverted.offsets")

        # Force multiple barrels
        build_stats = build_barrels(work_dir, target_bytes=32 * 1024)
        assert build_stats.num_barrels >= 3, (
            f"Expected >= 3 barrels for LRU test, got {build_stats.num_barrels}"
        )

        # Read barrel metadata so we know one word_id inside each barrel
        meta = json.loads((work_dir / "barrels" / BARRELS_META_FILE).read_text(encoding="utf-8"))
        barrels_info = meta["barrels"]
        b0_wid = barrels_info[0]["start_word_id"]
        b1_wid = barrels_info[1]["start_word_id"]
        b2_wid = barrels_info[2]["start_word_id"]

        pr = PostingsReader(str(work_dir / "inverted"))
        try:
            # Test 1: n_docs() answers from RAM with 0 barrel loads
            with BarrelStore(work_dir, max_cache_bytes=256 * 1024 * 1024) as store:
                assert store.num_words == pr.num_words

                for wid in range(store.num_words):
                    assert store.n_docs(wid) == pr.n_docs(wid), f"n_docs mismatch at {wid}"

                assert store.stats()["barrel_loads"] == 0, "n_docs() must not load any barrel!"
                assert store.stats()["cache_hits"] == 0

                # Test 2: Unknown word_id raises IndexError
                for bad_id in (-1, store.num_words, store.num_words + 100):
                    for fn in (store.n_docs, store.get_postings):
                        try:
                            fn(bad_id)
                            raise AssertionError(f"Expected IndexError for word_id={bad_id}")
                        except IndexError:
                            pass

                # Test 3: Exact parity with PostingsReader.get() across ALL words
                # Check edge words + 300 random words (or all if small)
                rnd = random.Random(42)
                sample_wids = {0, 1, store.num_words - 1}
                sample_wids.update(rnd.sample(range(store.num_words), min(300, store.num_words)))

                for wid in sorted(sample_wids):
                    got = store.get_postings(wid)
                    expected = pr.get(wid)
                    assert got == expected, f"Postings mismatch at word_id={wid}"
                    # Ensure positions are Python lists, matching PostingsReader
                    if got:
                        assert isinstance(got[0][2], list)

            # Test 4: Strict LRU eviction order & byte cap
            # Set cap to fit barrel 0 + barrel 1, but NOT barrel 0 + barrel 1 + barrel 2
            s0 = barrels_info[0]["size_bytes"]
            s1 = barrels_info[1]["size_bytes"]
            s2 = barrels_info[2]["size_bytes"]
            cap = max(s0 + s1, s0 + s2)

            with BarrelStore(work_dir, max_cache_bytes=cap) as store:
                # Miss -> loads barrel 0
                assert store.get_postings(b0_wid) == pr.get(b0_wid)
                assert store.stats()["barrel_loads"] == 1
                assert store.stats()["cache_hits"] == 0

                # Miss -> loads barrel 1
                assert store.get_postings(b1_wid) == pr.get(b1_wid)
                assert store.stats()["barrel_loads"] == 2
                assert store.stats()["cache_hits"] == 0

                # Hit on barrel 0 -> promotes barrel 0 to MRU
                assert store.get_postings(b0_wid) == pr.get(b0_wid)
                assert store.stats()["barrel_loads"] == 2
                assert store.stats()["cache_hits"] == 1

                # Miss on barrel 2 -> must evict barrel 1 (LRU), keeping barrel 0
                assert store.get_postings(b2_wid) == pr.get(b2_wid)
                assert store.stats()["barrel_loads"] == 3
                assert store.stats()["cache_bytes"] <= cap

                # Barrel 0 must still be a cache hit
                assert store.get_postings(b0_wid) == pr.get(b0_wid)
                assert store.stats()["barrel_loads"] == 3
                assert store.stats()["cache_hits"] == 2

                # Barrel 1 was evicted -> must trigger a disk load
                assert store.get_postings(b1_wid) == pr.get(b1_wid)
                assert store.stats()["barrel_loads"] == 4

            # After exiting 'with', close() must clear cached RAM
            assert store.stats()["cache_bytes"] == 0

            # Test 5: Tiny cache cap still works
            with BarrelStore(work_dir, max_cache_bytes=100) as store:
                assert store.get_postings(b0_wid) == pr.get(b0_wid)
                assert store.stats()["barrel_loads"] == 1
                assert store.stats()["cache_bytes"] == 0
        finally:
            pr.close()

    print(
        f"ALL BARREL TESTS PASSED: {build_stats.num_barrels} barrels, "
        f"exact parity with PostingsReader, zero-load n_docs(), and LRU eviction verified."
    )


if __name__ == "__main__":
    test_parity_and_lru_on_mini()