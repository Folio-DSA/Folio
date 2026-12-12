"""Ranking tests. Run: python -m pytest tests"""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from engine.tokenizer import tokenize_doc                       # noqa: E402
from engine.lexicon import build_lexicon, save_lexicon          # noqa: E402
from engine.forward_index import ForwardIndexWriter             # noqa: E402
from engine.metadata import MetadataWriter                      # noqa: E402
from engine.inverted_index import build_inverted_index          # noqa: E402
from engine.search import SearchEngine                          # noqa: E402
from engine.ranking import Ranker, make_snippet                 # noqa: E402

FILLER = "lorem ipsum dolor sit amet consectetur " * 3
DOCS = [
    # 0: "graph" only in the abstract
    {"id": "a0", "title": "Networks", "abstract": "A study of graph structures. " + FILLER},
    # 1: "graph" in the title
    {"id": "a1", "title": "Graph theory", "abstract": "A study of structures. " + FILLER},
    # 2: "tree" twice, short
    {"id": "a2", "title": "Trees", "abstract": "tree tree"},
    # 3: "tree" twice, very long
    {"id": "a3", "title": "Forests", "abstract": "tree tree " + FILLER * 8},
    # 4: "tree" once
    {"id": "a4", "title": "Forests two", "abstract": "tree " + FILLER},
    # 5: both words
    {"id": "a5", "title": "Graph and tree", "abstract": "graph tree algorithms " + FILLER},
    # 6: "tree" three times, same length as doc 4
    {"id": "a7", "title": "Forests three", "abstract": "tree tree tree " + FILLER},
    {"id": "a6", "title": "Other", "abstract": "something unrelated " + FILLER},
    # 8/9: same length and same words; only doc 9 has them next to each other
    {"id": "a8", "title": "Notes", "abstract": "kiwi " + "alpha beta gamma delta " * 3 + "mango"},
    {"id": "a9", "title": "Notes two", "abstract": "kiwi mango " + "alpha beta gamma delta " * 3},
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


class TestRanking(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        build(cls.tmp.name)
        cls.engine = SearchEngine(cls.tmp.name, store_kind="plain")
        cls.ranker = Ranker(cls.engine, cls.tmp.name)

    @classmethod
    def tearDownClass(cls):
        cls.ranker.close()
        cls.engine.close()
        cls.tmp.cleanup()

    def order(self, q):
        return [d for d, _ in self.ranker.search(q, limit=50)["results"]]

    def test_title_match_beats_abstract_match(self):
        o = self.order("graph")
        self.assertLess(o.index(1), o.index(0))

    def test_shorter_document_wins_with_same_tf(self):
        o = self.order("tree")
        self.assertLess(o.index(2), o.index(3))

    def test_higher_tf_wins(self):
        o = self.order("tree")
        self.assertLess(o.index(6), o.index(4))

    def test_same_papers_as_plain_and_search(self):
        for q in ["graph", "tree", "graph tree", "graph structures", "tree lorem"]:
            plain = {d for d, _ in self.engine.search(q)["results"]}
            self.assertEqual(set(self.order(q)), plain, q)

    def test_phrase_beats_scattered_words(self):
        o = self.order("kiwi mango")
        self.assertLess(o.index(9), o.index(8))
        self.assertEqual(set(o), {8, 9})

    def test_phrase_order_matters(self):
        o = self.order("mango kiwi")          # doc 9 has "kiwi mango", not "mango kiwi"
        self.assertEqual(set(o), {8, 9})
        self.assertLess(o.index(8), o.index(9))

    def test_no_phrase_bonus_without_flag(self):
        r = Ranker(self.engine, self.tmp.name, phrase_boost=0)
        o = [d for d, _ in r.search("kiwi mango", limit=5)["results"]]
        r.close()
        self.assertEqual(o, [8, 9])           # tie broken by doc id

    def test_scores_sorted_descending(self):
        s = [x for _, x in self.ranker.search("tree", limit=50)["results"]]
        self.assertEqual(s, sorted(s, reverse=True))

    def test_unknown_and_empty(self):
        self.assertEqual(self.ranker.search("graph zzzunknown")["total"], 0)
        self.assertEqual(self.ranker.search("  ")["total"], 0)

    def test_pagination(self):
        full = self.order("lorem")
        p1 = [d for d, _ in self.ranker.search("lorem", limit=2, offset=0)["results"]]
        p2 = [d for d, _ in self.ranker.search("lorem", limit=2, offset=2)["results"]]
        self.assertEqual(p1 + p2, full[:4])
        self.assertEqual(self.ranker.search("lorem", limit=2)["total"], len(full))

    def test_snippets(self):
        r = self.ranker.search_with_snippets("graph")
        self.assertTrue(all({"id", "title", "snippet", "score"} == set(x) for x in r["results"]))

    def test_make_snippet_window(self):
        text = ("word " * 100) + "needle " + ("word " * 100)
        s = make_snippet(text, ["needle"])
        self.assertIn("needle", s)
        self.assertLessEqual(len(s), 230)
        self.assertTrue(s.startswith("...") and s.endswith("..."))
        self.assertEqual(make_snippet("short text", ["x"]), "short text")


if __name__ == "__main__":
    unittest.main()
