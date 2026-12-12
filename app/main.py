"""FastAPI app: /search (ranked keyword or semantic), /suggest, /paper/{id}, /add.

Everything works on the files in the index folder (index/full, or index/mini if
index/full does not exist; override with the INDEX_DIR environment variable).
If the folder has barrels, search reads through CombinedBarrelStore, so a paper
added with /add is searchable immediately (until scripts/merge_delta.py folds
the delta into the main index).
"""
import os
import threading

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

from engine.glove import GloveVectors
from engine.ranking import Ranker
from engine.search import SearchEngine
from engine.semantic import SemanticSearch
from engine.tokenizer import tokenize_doc
from engine.trie import Trie

app = FastAPI(title="arXiv Search Engine")
from fastapi.middleware.cors import CORSMiddleware
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])
PAGE_SIZE = 10
CACHE_BYTES = 64 * 1024 * 1024

_state = {}
_lock = threading.RLock()        # one request at a time touches the index (simple and safe)


def _default_index_dir():
    if os.environ.get("INDEX_DIR"):
        return os.environ["INDEX_DIR"]
    return "index/full" if os.path.isdir("index/full") else "index/mini"


def get_ranker():
    """Opens the index once, on the first request."""
    with _lock:
        if "ranker" not in _state:
            d = _default_index_dir()
            store = None
            if os.path.isdir(os.path.join(d, "barrels")):
                from engine.delta import CombinedBarrelStore
                store = CombinedBarrelStore(d, max_cache_bytes=CACHE_BYTES)
            engine = SearchEngine(d, store=store)
            _state["dir"] = d
            _state["store"] = store
            _state["engine"] = engine
            _state["ranker"] = Ranker(engine, d)
            _state["trie"] = Trie(engine.lexicon)
            _state["semantic"] = None
            if os.path.exists(os.path.join(d, "docvecs.f32")) and os.path.exists(os.path.join(d, "glove.vec")):
                _state["semantic"] = SemanticSearch(engine, _state["ranker"], d, GloveVectors(d))
        return _state["ranker"]


class NewPaper(BaseModel):
    title: str = Field(..., min_length=1)
    abstract: str = ""
    authors: str = ""


@app.get("/search")
def search(q: str = Query(..., min_length=1), mode: str = "keyword", page: int = Query(1, ge=1)):
    if mode not in ("keyword", "semantic"):
        raise HTTPException(400, "mode must be keyword or semantic")
    with _lock:
        ranker = get_ranker()
        engine = ranker
        if mode == "semantic":
            if _state["semantic"] is None:
                raise HTTPException(503, "semantic search is not built: run scripts/build_glove_subset.py "
                                         "and scripts/build_docvecs.py")
            engine = _state["semantic"]
        r = engine.search_with_snippets(q, limit=PAGE_SIZE, offset=(page - 1) * PAGE_SIZE)
    return {"total": r["total"], "page": page, "results": r["results"]}


@app.get("/suggest")
def suggest(prefix: str = ""):
    """Completions of the last word in the box; earlier words are kept
    ('data stru' -> 'data structures'). Each suggestion replaces the whole box text."""
    with _lock:
        get_ranker()
        return {"suggestions": _state["trie"].suggest(prefix, limit=8)}


@app.get("/paper/{paper_id}")
def paper(paper_id: int):
    with _lock:
        try:
            p = get_ranker().papers.get(paper_id)
        except KeyError:
            raise HTTPException(404, "paper not found")
    return {k: p[k] for k in ("id", "title", "abstract", "authors", "categories", "date")}


@app.post("/add")
def add(p: NewPaper):
    """Adds a paper. It is searchable (keyword, semantic, autocomplete) as soon as this returns."""
    with _lock:
        ranker = get_ranker()
        store = _state["store"]
        if store is None:
            raise HTTPException(503, "dynamic addition needs barrels: run scripts/build_barrels.py")
        try:
            doc_id = store.add_paper(p.title, p.abstract, p.authors)
        except ValueError as e:
            raise HTTPException(400, str(e))
        # bring every in-memory structure up to date with the new paper
        engine, trie = _state["engine"], _state["trie"]
        tokens, _ = tokenize_doc(p.title, p.abstract)
        new_words = {}
        for tok in set(tokens):
            wid = store.delta.get_word_id(tok)
            if tok not in engine.lexicon and wid is not None:
                engine.lexicon[tok] = wid
                new_words[wid] = tok
        for wid in sorted(new_words):
            trie.add(new_words[wid], wid)
        ranker.refresh()
        if _state["semantic"] is not None:
            _state["semantic"].sync()
    return {"id": doc_id, "status": "added"}
