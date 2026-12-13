"""Ranked search: BM25 + title boost on top of the AND search.

Same matching rule as engine/search.py (all query words must be in the paper),
but results are ordered by relevance instead of by the sum of term frequencies.

    score(doc) = sum over query words of
        idf(w) * tf*(K1+1) / (tf + K1*(1 - B + B*len/avg_len))     (BM25)
      + TITLE_BOOST * idf(w)   if the word appears in the title
    + PHRASE_BOOST * sum(idf) if the query has 2+ words and the paper contains
                              them next to each other, in the query order

tf = how often the word is in the paper (title + abstract), len = tokens in the
paper. Title membership comes from the stored positions (position < title_len).

Document lengths are read from the first 8 bytes of each record in forward.bin
once at start-up (60k papers, a fraction of a second, ~300 KB of RAM).
"""
import bisect
import heapq
import math
import os
import re
import struct
import threading
import time

from engine.indexing.metadata import read_metadata
from engine.indexing.forward_index import load_offsets
from engine.tokenizer import tokenize

K1 = 1.5
B = 0.75
TITLE_BOOST = 1.5
PHRASE_WINDOW = 200    # how many top BM25 results get the phrase check
PHRASE_BOOST = 2.0     # times the sum of idf, when the query words appear together in order
SNIPPET_CHARS = 220


class PaperStore:
    """Reads one paper's metadata straight from metadata.jsonl (no database)."""

    def __init__(self, index_dir):
        self._dir = index_dir
        self._lock = threading.Lock()
        self._f = None
        self.refresh()

    def refresh(self):
        """Re-read the files, e.g. after papers were added."""
        with self._lock:
            if self._f:
                self._f.close()
            self._f = open(os.path.join(self._dir, "metadata.jsonl"), "rb")
            self._off = load_offsets(os.path.join(self._dir, "metadata.offsets"))
            self.num_docs = len(self._off) - 1

    def raw(self, doc_id):
        with self._lock:
            if not 0 <= doc_id < self.num_docs:
                raise KeyError(doc_id)
            return read_metadata(self._f, self._off, doc_id)

    def get(self, doc_id):
        r = self.raw(doc_id)
        return {"id": doc_id, "arxiv_id": r.get("id", ""), "title": r.get("title", ""),
                "abstract": r.get("abstract", ""), "authors": r.get("authors", ""),
                "categories": r.get("categories", ""), "date": r.get("update_date", "")}

    def close(self):
        self._f.close()


def make_snippet(text, words, max_chars=SNIPPET_CHARS):
    """A window of the abstract around the first query word that appears in it."""
    text = " ".join(text.split())
    if len(text) <= max_chars:
        return text
    best = None
    for w in words:
        m = re.search(r"\b" + re.escape(w) + r"\b", text, re.IGNORECASE)
        if m and (best is None or m.start() < best):
            best = m.start()
    start = 0 if best is None else max(0, best - max_chars // 3)
    if start > 0:                                   # begin at a word boundary
        sp = text.find(" ", start)
        start = start if sp == -1 or sp - start > 20 else sp + 1
    end = start + max_chars
    if end < len(text):                             # end at a word boundary
        sp = text.rfind(" ", start, end)
        end = sp if sp > start else end
    return ("..." if start > 0 else "") + text[start:end].strip() + ("..." if end < len(text) else "")


class Ranker:
    def __init__(self, engine, index_dir, k1=K1, b=B, title_boost=TITLE_BOOST,
                 phrase_boost=PHRASE_BOOST):
        self.engine = engine
        self.k1, self.b, self.title_boost, self.phrase_boost = k1, b, title_boost, phrase_boost
        self.index_dir = index_dir
        self.papers = PaperStore(index_dir)
        self.n = 0
        self.title_len = []
        self.doc_len = []
        self.avg_len = 1.0
        self._len_sum = 0
        self.refresh(papers=False)

    def refresh(self, papers=True):
        """Pick up papers added since the last call (reads only the new records)."""
        offsets = load_offsets(os.path.join(self.index_dir, "forward.offsets"))
        new_n = len(offsets) - 1
        with open(os.path.join(self.index_dir, "forward.bin"), "rb") as f:
            for i in range(self.n, new_n):
                f.seek(offsets[i])
                _, tl, total = struct.unpack("<IHH", f.read(8))
                self.title_len.append(tl)
                self.doc_len.append(total)
                self._len_sum += total
        self.n = new_n
        self.avg_len = (self._len_sum / self.n) if self.n else 1.0
        if papers:
            self.papers.refresh()

    def close(self):
        self.papers.close()

    def _idf(self, n_docs):
        return math.log(1.0 + (self.n - n_docs + 0.5) / (n_docs + 0.5))

    def search(self, query, limit=10, offset=0):
        """-> {"results": [(doc_id, score)], "total", "terms", "unknown", "time_ms"}.

        total = all papers containing every word; results = the requested page,
        best first.
        """
        t0 = time.perf_counter()
        store = self.engine.store
        ids, unknown = self.engine.parse(query)
        order = list(ids)                                    # query order, for the phrase bonus
        scored = {}
        lists = []
        if ids and not unknown:
            ids.sort(key=store.n_docs)                       # rarest word first
            candidates = None
            for wid in ids:
                post = store.get_postings(wid)
                lists.append((wid, post))
                present = {d for d, _, _ in post}
                candidates = present if candidates is None else candidates & present
                if not candidates:
                    break
            if candidates:
                k1, b, avg = self.k1, self.b, self.avg_len
                for wid, post in lists:
                    idf = self._idf(len(post))
                    for d, tf, pos in post:
                        if d not in candidates:
                            continue
                        norm = tf + k1 * (1 - b + b * self.doc_len[d] / avg)
                        s = idf * tf * (k1 + 1) / norm
                        tl = self.title_len[d]
                        if tl and pos and pos[0] < tl:       # positions are sorted
                            s += self.title_boost * idf
                        scored[d] = scored.get(d, 0.0) + s
        total = len(scored)
        need = offset + limit
        phrase = len(order) > 1 and len(order) == len(lists) and bool(scored) and self.phrase_boost
        # with a phrase bonus, re-score a wider window so a phrase match ranked
        # e.g. 50th by BM25 can still move to the top
        window = max(PHRASE_WINDOW, need) if phrase else need
        top = heapq.nsmallest(window, scored.items(), key=lambda kv: (-kv[1], kv[0]))
        if phrase:
            top = self._phrase_rescore(top, order, lists)
        return {"results": top[offset:offset + limit], "total": total, "terms": ids,
                "unknown": unknown, "time_ms": (time.perf_counter() - t0) * 1000}

    def _phrase_rescore(self, top, order, lists):
        """Adds the phrase bonus to the best candidates only (cheap) and re-sorts them."""
        by_word = {wid: post for wid, post in lists}
        bonus = self.phrase_boost * sum(self._idf(len(by_word[w])) for w in order)
        out = []
        for d, sc in top:
            pos_lists = []
            for w in order:
                post = by_word[w]
                i = bisect.bisect_left(post, (d,))
                pos_lists.append(post[i][2])                 # d is a candidate: it is in every list
            first = pos_lists[0]
            rest = [set(p) for p in pos_lists[1:]]
            if any(all((p + k + 1) in rest[k] for k in range(len(rest))) for p in first):
                sc += bonus
            out.append((d, sc))
        out.sort(key=lambda kv: (-kv[1], kv[0]))
        return out

    def search_with_snippets(self, query, limit=10, offset=0):
        """Like search(), but results are dicts ready for the API."""
        r = self.search(query, limit, offset)
        words = list(dict.fromkeys(tokenize(query)))
        out = []
        for d, score in r["results"]:
            rec = self.papers.raw(d)
            out.append({"id": d, "title": rec.get("title", ""),
                        "snippet": make_snippet(rec.get("abstract", ""), words),
                        "score": round(score, 4)})
        r["results"] = out
        return r
