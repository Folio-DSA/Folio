"""Search tests. Run: python -m pytest tests"""
import os
import tempfile
import unittest

from engine.tokenizer import tokenize_doc
from engine.lexicon import build_lexicon, save_lexicon
from engine.indexing.forward_index import ForwardIndexWriter
from engine.indexing.metadata import MetadataWriter
from engine.indexing.inverted_index import build_inverted_index
from engine.retrieval.search import SearchEngine

DOCS = [
    {"id": "1", "title": "Data Structures and Algorithms", "abstract": "We study data structures and sorting algorithms."},
    {"id": "2", "title": "Search engines", "abstract": "A search engine uses an inverted index and data structures."},
    {"id": "3", "title": "Index", "abstract": "index index index of data"},
    {"id": "4", "title": "Graph algorithms", "abstract": "Shortest path algorithms on a graph."},
    {"id": "5", "title": "Sorting", "abstract": "Sorting data with algorithms and structures"},
]


def build(d):
    tok = [tokenize_doc(r["title"], r["abstract"]) for r in DOCS]
    lex = build_lexicon(t for t, _ in tok)
    save_lexicon(lex, os.path.join(d, "lexicon.json"))
    fwd = ForwardIndexWriter(os.path.join(d, "forward"))
    meta = MetadataWriter(os.path.join(d, ""))
    for i, (r, (tokens, tl)) in enumerate(zip(DOCS, tok)):
        fwd.add(i, [lex[t] for t in tokens], tl)
        meta.add(r)
    fwd.close()
    meta.close()
    build_inverted_index(os.path.join(d, "forward"), os.path.join(d, "inverted"),
                         lexicon_path=os.path.join(d, "lexicon.json"))


def brute_force(query_words):
    out = set()
    for i, r in enumerate(DOCS):
        tokens, _ = tokenize_doc(r["title"], r["abstract"])
        if all(w in tokens for w in query_words):
            out.add(i)
    return out


class TestSearch(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        build(cls.tmp.name)
        cls.engine = SearchEngine(cls.tmp.name, store_kind="plain")

    @classmethod
    def tearDownClass(cls):
        cls.engine.close()
        cls.tmp.cleanup()

    def ids(self, q):
        return {d for d, _ in self.engine.search(q)["results"]}

    def test_single_word(self):
        self.assertEqual(self.ids("data"), {0, 1, 2, 4})
        self.assertEqual(self.ids("graph"), {3})

    def test_multi_word_all_words_not_adjacent(self):
        self.assertEqual(self.ids("data structures and algorithms"), brute_force(["data", "structures", "and", "algorithms"]))
        self.assertEqual(self.ids("sorting structures"), {0, 4})

    def test_matches_brute_force_for_many_queries(self):
        words = ["data", "structures", "algorithms", "index", "search", "graph", "sorting", "and", "of", "uses"]
        for a in words:
            for b in words:
                self.assertEqual(self.ids(f"{a} {b}"), brute_force([a, b]), f"{a} {b}")

    def test_case_punctuation_and_repeats(self):
        self.assertEqual(self.ids("DATA, Structures!"), self.ids("structures data data"))

    def test_unknown_word_gives_no_results(self):
        r = self.engine.search("data zzzzunknown")
        self.assertEqual(r["total"], 0)
        self.assertEqual(r["unknown"], ["zzzzunknown"])

    def test_empty_query(self):
        self.assertEqual(self.engine.search("   ")["total"], 0)

    def test_score_and_limit(self):
        r = self.engine.search("index", limit=1)
        self.assertEqual(r["total"], 2)
        self.assertEqual(len(r["results"]), 1)
        self.assertEqual(r["results"][0][0], 2)       # doc 2 has "index" 4 times: highest score


if __name__ == "__main__":
    unittest.main()
