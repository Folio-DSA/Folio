"""Single-word and multi-word (AND) search on top of the inverted index.

All query words must be in the document, but they do not need to be adjacent.
The posting lists are read through a "store" object with this interface:

    store.get_postings(word_id) -> [(doc_id, freq, [positions])]  sorted by doc_id
    store.n_docs(word_id)       -> number of documents containing the word
    store.stats()               -> dict (optional numbers for benchmarks)
    store.close()

BarrelStore (engine/barrels.py) is the real store. PlainStore below reads
inverted.bin directly with no barrels; it is the baseline for comparisons.
"""
import json
import os
import time

from engine.tokenizer import tokenize
from engine.verify import PostingsReader


class PlainStore:
    """No barrels: reads postings straight from inverted.bin."""

    def __init__(self, index_dir):
        self._r = PostingsReader(os.path.join(index_dir, "inverted"))
        self.num_words = self._r.num_words

    def get_postings(self, word_id):
        return self._r.get(word_id)

    def n_docs(self, word_id):
        return self._r.n_docs(word_id)

    def stats(self):
        return {}

    def close(self):
        self._r.close()


def open_store(index_dir, kind="auto"):
    """kind: 'barrels', 'plain', or 'auto' (barrels if index_dir/barrels exists)."""
    if kind in ("auto", "barrels"):
        has_barrels = os.path.isdir(os.path.join(index_dir, "barrels"))
        if kind == "barrels" or has_barrels:
            from engine.indexing.barrels import BarrelStore   # ImportError if not written yet
            return BarrelStore(index_dir)
    return PlainStore(index_dir)


class SearchEngine:
    def __init__(self, index_dir, store=None, store_kind="auto"):
        with open(os.path.join(index_dir, "lexicon.json"), encoding="utf-8") as f:
            self.lexicon = json.load(f)
        self.store = store if store is not None else open_store(index_dir, store_kind)

    def close(self):
        self.store.close()

    def parse(self, query):
        """Query text -> (word_ids, unknown_words). Duplicates are removed."""
        words, seen = [], set()
        for t in tokenize(query):
            if t not in seen:
                seen.add(t)
                words.append(t)
        ids = [self.lexicon[w] for w in words if w in self.lexicon]
        unknown = [w for w in words if w not in self.lexicon]
        return ids, unknown

    def search(self, query, limit=None):
        """Returns a dict: results [(doc_id, score)], total, terms, unknown, time_ms.

        Score is the sum of the term frequencies, a placeholder until the real
        ranking is added. An unknown word means no document can match all words.
        """
        t0 = time.perf_counter()
        ids, unknown = self.parse(query)
        results = []
        if ids and not unknown:
            ids.sort(key=self.store.n_docs)              # rarest word first
            current = {d: f for d, f, _ in self.store.get_postings(ids[0])}
            for wid in ids[1:]:
                if not current:
                    break                                # nothing left to match
                nxt = {}
                for d, f, _ in self.store.get_postings(wid):
                    if d in current:
                        nxt[d] = current[d] + f
                current = nxt
            results = sorted(current.items(), key=lambda kv: (-kv[1], kv[0]))
        total = len(results)
        if limit is not None:
            results = results[:limit]
        return {"results": results, "total": total, "terms": ids, "unknown": unknown,
                "time_ms": (time.perf_counter() - t0) * 1000}
