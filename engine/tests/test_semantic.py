"""Semantic search tests (tiny fake GloVe file, 4 dimensions). Run: python -m pytest tests"""
import os
import tempfile
import unittest

from engine.tests.test_ranking import DOCS, build
from engine.semantic.glove import GloveVectors, build_glove_subset
from engine.lexicon import load_lexicon
from engine.retrieval.ranking import Ranker
from engine.retrieval.search import SearchEngine
from engine.semantic.semantic import SemanticSearch, build_docvecs

GLOVE = """fruit 0 0 0.95 0.05
network 0.95 0.05 0 0
car 0 0 0 1
graph 1 0 0 0
networks 0.95 0.05 0 0
structures 0.5 0.5 0 0
tree 0 1 0 0
trees 0 1 0 0
forests 0 0.9 0.1 0
kiwi 0 0 1 0
mango 0 0 0.9 0.1
zzzjunk 1 1 1 1
"""


def make_semantic_files(d):
    with open(os.path.join(d, "glove.txt"), "w") as f:
        f.write(GLOVE)
    return build_glove_subset(os.path.join(d, "glove.txt"), load_lexicon(os.path.join(d, "lexicon.json")),
                              d, extra_top=2)


class TestSemantic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        build(cls.tmp.name)
        cls.kept = make_semantic_files(cls.tmp.name)
        cls.engine = SearchEngine(cls.tmp.name, store_kind="plain")
        cls.glove = GloveVectors(cls.tmp.name)
        build_docvecs(cls.tmp.name, cls.engine, cls.glove)
        cls.ranker = Ranker(cls.engine, cls.tmp.name)
        cls.sem = SemanticSearch(cls.engine, cls.ranker, cls.tmp.name, cls.glove)

    @classmethod
    def tearDownClass(cls):
        cls.ranker.close()
        cls.engine.close()
        cls.tmp.cleanup()

    def ids(self, q, **kw):
        return [d for d, _ in self.sem.search(q, **kw)["results"]]

    def test_glove_subset_rule(self):
        self.assertEqual(self.kept[1], 4)                        # dimension
        self.assertIn("fruit", self.glove.words)                 # in the first extra_top lines
        self.assertIn("graph", self.glove.words)                 # in the lexicon
        self.assertNotIn("car", self.glove.words)                # neither
        self.assertNotIn("zzzjunk", self.glove.words)

    def test_finds_papers_without_the_query_word(self):
        # "fruit" appears in no paper, but kiwi/mango papers (8, 9) are close to it
        self.assertEqual(set(self.ids("fruit")[:2]), {8, 9})

    def test_synonym_query(self):
        top = self.ids("network")[:3]
        self.assertTrue(set(top) & {0, 1, 5})                    # graph papers

    def test_doc_vectors_are_unit_length_or_zero(self):
        import numpy as np
        norms = np.linalg.norm(np.asarray(self.sem.vecs), axis=1)
        self.assertTrue(all(abs(n - 1) < 1e-4 or n == 0 for n in norms))
        self.assertEqual(self.sem.vecs.shape, (len(DOCS), 4))

    def test_unknown_query(self):
        self.assertEqual(self.sem.search("qwertyuiop")["results"], [])
        self.assertEqual(self.sem.search("")["total"], 0)

    def test_scores_sorted_and_paged(self):
        r = self.sem.search("fruit", limit=50)["results"]
        s = [x for _, x in r]
        self.assertEqual(s, sorted(s, reverse=True))
        self.assertEqual([d for d, _ in self.sem.search("fruit", limit=2, offset=1)["results"]],
                         [d for d, _ in r[1:3]])

    def test_snippets(self):
        r = self.sem.search_with_snippets("fruit")
        self.assertTrue(r["results"])
        self.assertEqual(set(r["results"][0]), {"id", "title", "snippet", "score"})

    def test_explain_lists_related_paper_words(self):
        terms = {item["term"]: item for item in self.sem.explain("kiwi fruit unknownword", 8)}
        self.assertTrue(terms["fruit"]["known"])
        related = {item["term"] for item in terms["fruit"]["related"]}
        self.assertTrue(related & {"kiwi", "mango"})
        self.assertTrue(all(0.35 <= item["score"] <= 1.0 for item in terms["fruit"]["related"]))
        exact = terms["kiwi"]["related"][0]
        self.assertEqual(exact["term"], "kiwi")
        self.assertTrue(exact["exact"])
        self.assertFalse(any(item["exact"] for item in terms["fruit"]["related"]))
        self.assertFalse(terms["unknownword"]["known"])
        self.assertEqual(terms["unknownword"]["related"], [])


if __name__ == "__main__":
    unittest.main()
