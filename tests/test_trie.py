"""Trie tests. Run: python -m pytest tests"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from engine.trie import Trie                                    # noqa: E402

# word -> id, lower id = more frequent
LEX = {"the": 0, "data": 1, "of": 2, "algorithm": 3, "algorithms": 4, "and": 5,
       "structure": 6, "structures": 7, "database": 8, "dataset": 9, "x2": 10,
       "al": 11, "alg": 12, "a": 13}


def brute(prefix, k=8):
    ok = [(i, w) for w, i in LEX.items()
          if w.startswith(prefix) and w.isalpha() and len(w) >= 2 and w not in ("the", "of", "and")]
    return [w for _, w in sorted(ok)][:k]


class TestTrie(unittest.TestCase):
    def setUp(self):
        self.t = Trie(LEX)

    def test_most_frequent_first(self):
        self.assertEqual(self.t.complete_word("da"), ["data", "database", "dataset"])
        self.assertEqual(self.t.complete_word("alg"), ["algorithm", "algorithms", "alg"])

    def test_matches_brute_force_for_every_prefix(self):
        for w in LEX:
            for n in range(1, len(w) + 1):
                p = w[:n]
                self.assertEqual(self.t.complete_word(p), brute(p), p)

    def test_limit_k(self):
        lex = {f"ab{c}": i for i, c in enumerate("abcdefghijkl")}
        t = Trie(lex, k=3)
        self.assertEqual(t.complete_word("ab"), ["aba", "abb", "abc"])
        self.assertEqual(t.complete_word("ab", limit=2), ["aba", "abb"])

    def test_filters(self):
        self.assertEqual(self.t.complete_word("th"), [])          # stopword
        self.assertEqual(self.t.complete_word("x"), [])           # contains a digit
        self.assertEqual(self.t.complete_word("a", limit=20).count("a"), 0)  # 1 letter

    def test_unknown_prefix_and_case(self):
        self.assertEqual(self.t.complete_word("zzz"), [])
        self.assertEqual(self.t.complete_word("DA"), self.t.complete_word("da"))

    def test_add_new_word_goes_last(self):
        self.t.add("dataflow", 100)
        self.assertEqual(self.t.complete_word("data"), ["data", "database", "dataset", "dataflow"])
        self.t.add("dataflow", 100)                               # adding twice changes nothing
        self.assertEqual(self.t.complete_word("dataf"), ["dataflow"])
        self.t.add("the", 101)                                    # stopword: ignored
        self.assertEqual(self.t.complete_word("th"), [])

    def test_suggest_keeps_earlier_words(self):
        self.assertEqual(self.t.suggest("data stru"), ["data structure", "data structures"])
        self.assertEqual(self.t.suggest("stru"), ["structure", "structures"])
        self.assertEqual(self.t.suggest("data "), [])
        self.assertEqual(self.t.suggest(""), [])


if __name__ == "__main__":
    unittest.main()
