"""Semantic search: a query and every paper are one vector each; rank by cosine.

Paper vector  = normalised sum over the paper's words of  idf(w) * (1 + log tf) * glove(w)
                (a title occurrence counts twice).
Query vector  = normalised sum over the query's words of  idf(w) * glove(w).
Words missing from GloVe are skipped.

Paper vectors live in one file, read with numpy.memmap (not loaded into RAM):
    docvecs.f32    float32, row-major, shape (N, dim), row i = doc_id i,
                   every row has length 1 (or is all zeros if no word was known)
    docvecs.json   {"dim": dim, "n": N}
"""
import json
import math
import os
import time

import numpy as np

from engine.indexing.forward_index import load_offsets, read_doc
from engine.tokenizer import tokenize

MAX_RESULTS = 100


def word_weight_table(engine, num_docs):
    """idf per word id, from the inverted index."""
    store = engine.store
    n_words = len(engine.lexicon)
    idf = np.zeros(n_words, dtype=np.float32)
    for wid in range(n_words):
        df = store.n_docs(wid)
        idf[wid] = math.log(1.0 + (num_docs - df + 0.5) / (df + 0.5))
    return idf


def doc_vector(terms, row_of, idf_of, glove):
    """terms: iterable of (word_id, title_freq, abstract_freq). Returns a unit vector (or zeros)."""
    vec = np.zeros(glove.dim, dtype=np.float32)
    for wid, title_freq, abstract_freq in terms:
        r = row_of(wid)
        if r < 0:
            continue
        tf = 2 * title_freq + abstract_freq
        vec += idf_of(wid) * (1.0 + math.log(tf)) * glove.matrix[r]
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm > 0 else vec


def build_docvecs(index_dir, engine, glove, progress=None):
    """Writes docvecs.f32 / docvecs.json. Returns the number of papers."""
    from engine.indexing.forward_reader import ForwardIndexReader
    inv_lex = {wid: w for w, wid in engine.lexicon.items()}
    rows = np.full(len(inv_lex), -1, dtype=np.int64)       # word id -> glove row
    for wid, w in inv_lex.items():
        rows[wid] = glove.words.get(w, -1)
    with ForwardIndexReader(os.path.join(index_dir, "forward")) as fr:
        n = fr.num_docs
        idf = word_weight_table(engine, n)
        with open(os.path.join(index_dir, "docvecs.f32"), "wb") as f:
            for doc in fr.iter_docs():
                vec = doc_vector(((t.word_id, t.title_freq, t.abstract_freq) for t in doc.terms),
                                 lambda w: rows[w], lambda w: idf[w], glove)
                f.write(vec.tobytes())
                if progress and (doc.doc_id + 1) % 10000 == 0:
                    progress(doc.doc_id + 1, n)
    with open(os.path.join(index_dir, "docvecs.json"), "w") as f:
        json.dump({"dim": glove.dim, "n": n}, f)
    return n


class SemanticSearch:
    def __init__(self, engine, ranker, index_dir, glove):
        with open(os.path.join(index_dir, "docvecs.json")) as f:
            meta = json.load(f)
        if meta["dim"] != glove.dim:
            raise ValueError("docvecs.f32 and glove.vec have different dimensions")
        self.engine, self.ranker, self.glove = engine, ranker, glove
        self.index_dir = index_dir
        self.n_main = meta["n"]                   # papers that have a vector in docvecs.f32
        self.vecs = np.memmap(os.path.join(index_dir, "docvecs.f32"), dtype=np.float32,
                              mode="r").reshape(self.n_main, meta["dim"])
        self.idf = word_weight_table(engine, self.n_main)
        self.extra = np.zeros((0, meta["dim"]), dtype=np.float32)   # papers added later (RAM)
        self.sync()

    @property
    def n(self):
        return self.n_main + len(self.extra)

    def _idf(self, wid):
        if wid < len(self.idf):
            return float(self.idf[wid])
        df = self.engine.store.n_docs(wid)
        return math.log(1.0 + (self.n_main - df + 0.5) / (df + 0.5))

    def sync(self):
        """Compute vectors for papers that are not in docvecs.f32 (added after it was
        built). Runs at start-up and after each /add; only new papers are processed."""
        offs = load_offsets(os.path.join(self.index_dir, "forward.offsets"))
        total = len(offs) - 1
        if total <= self.n:
            return
        inv = {wid: w for w, wid in self.engine.lexicon.items() if wid >= len(self.idf)}
        row_of = lambda wid: self.glove.words.get(inv.get(wid, ""), -1) if wid >= len(self.idf) \
            else self._row_main(wid)
        new = []
        with open(os.path.join(self.index_dir, "forward.bin"), "rb") as f:
            for d in range(self.n, total):
                doc = read_doc(f, offs, d)
                terms = [(w, tfr, afr) for w, tfr, afr, _ in doc["terms"]]
                new.append(doc_vector(terms, row_of, self._idf, self.glove))
        self.extra = np.vstack([self.extra, np.asarray(new, dtype=np.float32)])

    def _row_main(self, wid):
        if not hasattr(self, "_rows"):
            self._rows = {}
            for w, i in self.engine.lexicon.items():
                if i < len(self.idf):
                    self._rows[i] = self.glove.words.get(w, -1)
        return self._rows.get(wid, -1)

    def query_vector(self, query):
        vec = np.zeros(self.glove.dim, dtype=np.float32)
        used = []
        for w in tokenize(query):
            g = self.glove.get(w)
            if g is None:
                continue
            wid = self.engine.lexicon.get(w)
            vec += (self._idf(wid) if wid is not None else 1.0) * g
            used.append(w)
        norm = float(np.linalg.norm(vec))
        return (vec / norm if norm > 0 else None), used

    def search(self, query, limit=10, offset=0):
        """-> {"results": [(doc_id, cosine)], "total", "used", "time_ms"}; at most MAX_RESULTS papers."""
        t0 = time.perf_counter()
        q, used = self.query_vector(query)
        if q is None:
            return {"results": [], "total": 0, "used": used, "time_ms": 0.0}
        scores = self.vecs @ q
        if len(self.extra):
            scores = np.concatenate([scores, self.extra @ q])
        k = min(MAX_RESULTS, len(scores))
        top = np.argpartition(-scores, k - 1)[:k]
        top = sorted(((int(d), float(scores[d])) for d in top if scores[d] > 0),
                     key=lambda kv: (-kv[1], kv[0]))
        return {"results": top[offset:offset + limit], "total": len(top), "used": used,
                "time_ms": (time.perf_counter() - t0) * 1000}

    def explain(self, query, doc_id, limit=3, min_similarity=0.35):
        """For each query word, find the closest words present in a paper.

        Returns [{"term", "known", "related": [{"term", "score"}]}]. Cosine is
        measured between individual GloVe word vectors, so it explains why a
        paper can match even when the query words do not occur in its text.
        """
        rec = self.ranker.papers.raw(doc_id)
        paper_vectors = []
        seen = set()
        for word in tokenize(f"{rec.get('title', '')} {rec.get('abstract', '')}"):
            if word in seen:
                continue
            seen.add(word)
            vec = self.glove.get(word)
            if vec is None:
                continue
            norm = float(np.linalg.norm(vec))
            if norm > 0:
                paper_vectors.append((word, vec / norm))

        terms = []
        seen_query = set()
        for word in tokenize(query):
            if word in seen_query:
                continue
            seen_query.add(word)
            vec = self.glove.get(word)
            norm = float(np.linalg.norm(vec)) if vec is not None else 0.0
            if vec is None or norm == 0:
                terms.append({"term": word, "known": False, "related": []})
                continue
            unit = vec / norm
            scored = [
                (paper_word, float(paper_unit @ unit), paper_word == word)
                for paper_word, paper_unit in paper_vectors
            ]
            scored = [item for item in scored if item[1] >= min_similarity]
            scored.sort(key=lambda item: (-item[1], not item[2], item[0]))
            terms.append({
                "term": word,
                "known": True,
                "related": [
                    {"term": paper_word, "score": round(score, 3), "exact": exact}
                    for paper_word, score, exact in scored[:limit]
                ],
            })
        return terms

    def search_with_snippets(self, query, limit=10, offset=0):
        from engine.retrieval.ranking import make_snippet
        r = self.search(query, limit, offset)
        words = list(dict.fromkeys(tokenize(query)))
        out = []
        for d, score in r["results"]:
            rec = self.ranker.papers.raw(d)
            out.append({"id": d, "title": rec.get("title", ""),
                        "snippet": make_snippet(rec.get("abstract", ""), words),
                        "score": round(score, 4)})
        r["results"] = out
        return r
