"""What BarrelStore (engine/barrels.py) must do. Skipped until engine/barrels.py exists."""
import os
import tempfile
import unittest

from engine.verify import PostingsReader
from engine.tests.test_search import build

try:
    from engine.indexing.barrels import BarrelStore, build_barrels
except ImportError:
    BarrelStore = None


@unittest.skipIf(BarrelStore is None, "engine/barrels.py not written yet")
class TestBarrelContract(unittest.TestCase):
    def test_every_word_identical_for_several_barrel_sizes(self):
        for target in (64, 300, 1 << 20):         # tiny targets force many barrels
            with tempfile.TemporaryDirectory() as d:
                build(d)
                build_barrels(d, target_bytes=target)
                self.assertTrue(os.path.isdir(os.path.join(d, "barrels")))
                ref = PostingsReader(os.path.join(d, "inverted"))
                store = BarrelStore(d)
                for w in range(ref.num_words):
                    self.assertEqual(store.get_postings(w), ref.get(w), f"target={target} word={w}")
                    self.assertEqual(store.n_docs(w), ref.n_docs(w))
                store.close()

    def test_many_barrels_are_created_for_small_target(self):
        with tempfile.TemporaryDirectory() as d:
            build(d)
            build_barrels(d, target_bytes=64)
            files = [f for f in os.listdir(os.path.join(d, "barrels")) if f.endswith(".bin")]
            self.assertGreater(len(files), 3)

    def test_unknown_word_raises_index_error(self):
        with tempfile.TemporaryDirectory() as d:
            build(d)
            build_barrels(d, target_bytes=300)
            store = BarrelStore(d)
            with self.assertRaises(IndexError):
                store.get_postings(10 ** 6)
            store.close()

    def test_only_needed_barrels_are_loaded_and_cache_works(self):
        with tempfile.TemporaryDirectory() as d:
            build(d)
            build_barrels(d, target_bytes=64)
            store = BarrelStore(d)
            self.assertEqual(store.stats()["barrel_loads"], 0)
            store.get_postings(0)
            self.assertEqual(store.stats()["barrel_loads"], 1)    # one word -> one barrel
            store.get_postings(0)
            self.assertEqual(store.stats()["barrel_loads"], 1)    # served from cache
            self.assertGreaterEqual(store.stats()["cache_hits"], 1)
            for key in ("barrel_loads", "cache_hits", "cache_bytes"):
                self.assertIn(key, store.stats())
            store.close()

    def test_cache_respects_memory_cap(self):
        with tempfile.TemporaryDirectory() as d:
            build(d)
            build_barrels(d, target_bytes=64)
            store = BarrelStore(d, max_cache_bytes=200)
            ref = PostingsReader(os.path.join(d, "inverted"))
            for w in range(ref.num_words):
                self.assertEqual(store.get_postings(w), ref.get(w))
            self.assertLessEqual(store.stats()["cache_bytes"], 200 + 64 * 4)   # cap, with room for one barrel
            store.close()


if __name__ == "__main__":
    unittest.main()
