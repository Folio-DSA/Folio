import atexit
import logging
import os
import threading
import time
from functools import wraps
from uuid import UUID

from django.conf import settings
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.accounts.auth import Staff
from apps.pages import arxiv
from apps.pages.index import load, locked, matches
from engine.semantic.glove import GloveVectors
from engine.retrieval.ranking import Ranker, make_snippet
from engine.retrieval.search import SearchEngine
from engine.semantic.semantic import SemanticSearch
from engine.tokenizer import tokenize, tokenize_doc
from engine.trie import Trie

PAGE_SIZE = 10
CACHE_BYTES = 64 * 1024 * 1024
SEMANTIC_FILES = ("docvecs.f32", "docvecs.json", "glove.vec", "glove.json")

logger = logging.getLogger(__name__)
_state = {}
_lock = threading.RLock()  # one request at a time touches the index (simple and safe)
_trie_lock = threading.RLock()  # keeps autocomplete reads independent of searches


@atexit.register
def close_index():
    with _lock:
        if "ranker" in _state:
            _state["ranker"].close()
        if "engine" in _state:
            _state["engine"].close()
        _state.clear()


def get_ranker():
    """Opens the index once, on the first request."""
    with _lock:
        if "ranker" not in _state:
            d = os.getenv("INDEX_DIR", str(settings.DEFAULT_INDEX))
            store = None
            if os.path.isdir(os.path.join(d, "barrels")):
                from engine.indexing.delta import CombinedBarrelStore

                store = CombinedBarrelStore(d, max_cache_bytes=CACHE_BYTES)
            engine = SearchEngine(d, store=store)
            _state["dir"] = d
            _state["store"] = store
            _state["engine"] = engine
            _state["ranker"] = Ranker(engine, d)
            _state["trie"] = Trie(engine.lexicon)
            _state["semantic"] = None
            if all(os.path.exists(os.path.join(d, name)) for name in SEMANTIC_FILES):
                try:
                    _state["semantic"] = SemanticSearch(
                        engine, _state["ranker"], d, GloveVectors(d)
                    )
                except (OSError, ValueError, KeyError) as error:
                    logger.warning("Semantic search disabled for %s: %s", d, error)
        return _state["ranker"]


def indexed(fn):
    @wraps(fn)
    def wrapped(request, **kwargs):
        try:
            with _lock:
                return fn(request, get_ranker(), **kwargs)
        except OSError:
            return Response({"detail": "Index unavailable."}, status=503)

    return wrapped


def metadata(i, raw):
    arxiv = raw.get("arxiv") or raw.get("id", "")
    if str(arxiv).startswith("user."):
        arxiv = ""
    journal = raw.get("journal_ref")
    data = dict(
        id=i,
        kind="paper",
        title=raw["title"],
        authors=raw.get("authors", ""),
        categories=raw.get("categories", ""),
        date=raw.get("date") or raw.get("update_date", ""),
        venue=raw.get("venue") or journal or ("arXiv" if arxiv else ""),
        type=raw.get("type") or ("Journal article" if journal else "Preprint"),
        access=raw.get("access") or ("Open access" if arxiv else ""),
    )
    if arxiv:
        data.update(
            arxiv=arxiv,
            original=f"https://arxiv.org/abs/{arxiv}",
        )
    for key in ("doi", "license", "original"):
        if raw.get(key):
            data[key] = raw[key]
    return data


def catalog(ranker):
    if "catalog" not in _state:
        _state["catalog"] = [
            metadata(i, ranker.papers.raw(i)) for i in range(ranker.papers.num_docs)
        ]
    return _state["catalog"]


class Query(serializers.Serializer):
    q = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=512
    )
    mode = serializers.ChoiceField(["keyword", "semantic"], default="keyword")
    sort = serializers.ChoiceField(
        ["relevance", "newest", "oldest", "title"], default="relevance"
    )
    page = serializers.IntegerField(min_value=1, default=1)
    year = serializers.IntegerField(min_value=1, max_value=9999, required=False)
    endYear = serializers.IntegerField(min_value=1, max_value=9999, required=False)
    yearMatch = serializers.ChoiceField(["before", "after", "between"], required=False)
    subject = serializers.CharField(required=False)
    type = serializers.CharField(required=False)
    access = serializers.CharField(required=False)
    venue = serializers.CharField(required=False)
    author = serializers.CharField(required=False)

    def validate(self, data):
        if "endYear" in data:
            data.setdefault("yearMatch", "between")
        if (
            "yearMatch" in data
            and "year" not in data
            or (data.get("yearMatch") == "between") != ("endYear" in data)
            or data.get("endYear", 9999) < data.get("year", 0)
        ):
            raise serializers.ValidationError("Invalid year range.")
        return data


def accepts(doc, f):
    for field in ("type", "access"):
        if field in f and f[field] != doc.get(field):
            return False
    for field, key in (("author", "authors"), ("venue", "venue")):
        if field in f and f[field].casefold() not in doc.get(key, "").casefold():
            return False
    if "subject" in f and not any(
        code.startswith(f["subject"].lower())
        for code in doc.get("categories", "").lower().split()
    ):
        return False
    if "year" in f:
        year = doc.get("date", "")[:4]
        if not year.isdigit():
            return False
        if f.get("yearMatch") == "before":
            return int(year) <= f["year"]
        return f["year"] <= int(year) <= f.get("endYear", 9999)
    return True


@api_view(["GET"])
@indexed
def search(request, ranker, count=False, titles=False):
    started = time.perf_counter()
    params = Query(data=request.GET)
    params.is_valid(raise_exception=True)
    f = params.validated_data
    q, page, sort = f["q"], f["page"], f["sort"]
    docs = catalog(ranker)
    if not q:
        hits = enumerate([0] * len(docs))
    elif f["mode"] == "semantic":
        if _state["semantic"] is None:
            return Response(
                {"detail": "Meaning search is not available for this index."}, status=503
            )
        hits = _state["semantic"].search(q, limit=len(docs))["results"]
    else:
        hits = ranker.search(q, limit=len(docs))["results"]
    data = load()
    records = data["records"]
    results = [
        (docs[i], score)
        for i, score in hits
        if str(i) not in records and accepts(docs[i], f)
    ]
    if f["mode"] == "keyword":
        for item, score in matches(q, data):
            key = item["id"]
            if key.isdigit():
                doc = dict(docs[int(key)], title=item["title"], text=item["text"])
            else:
                if not item.get("arxiv"):
                    continue
                doc = dict(metadata(key, item), text=item["text"])
            if accepts(doc, f):
                results.append((doc, score))
    if count:
        return Response(
            {
                "total": len(results),
                "elapsed": round((time.perf_counter() - started) * 1000, 2),
            }
        )
    results.sort(key=lambda row: (row[0]["kind"], row[0]["id"]))
    if sort == "relevance":
        results.sort(key=lambda row: -row[1])
    elif sort == "title":
        results.sort(key=lambda row: row[0]["title"].casefold())
    else:
        results.sort(key=lambda row: row[0]["date"], reverse=sort == "newest")
    start = (page - 1) * PAGE_SIZE
    output = []
    for doc, score in results[start : start + PAGE_SIZE]:
        item = dict(doc, score=round(score, 4))
        if titles:
            for key in ("abstract", "authors", "snippet", "text"):
                item.pop(key, None)
        else:
            text = (
                item.pop("text")
                if "text" in item
                else ranker.papers.raw(doc["id"]).get("abstract", "")
            )
            item.update(snippet=make_snippet(text, tokenize(q)), abstract=text)
        if q and f["mode"] == "semantic" and _state["semantic"] is not None:
            try:
                item["semantic_match"] = _state["semantic"].explain(q, doc["id"])
            except (KeyError, IndexError, OSError, ValueError):
                item["semantic_match"] = []
        output.append(item)
    return Response(
        {
            "total": len(results),
            "page": page,
            "results": output,
            "elapsed": round((time.perf_counter() - started) * 1000, 2),
        }
    )


@api_view(["GET"])
@indexed
def capabilities(request, ranker):
    return Response({"semantic": _state["semantic"] is not None})


@api_view(["GET"])
@indexed
def subjects(request, ranker):
    labels = {
        "cs.LG": "Machine Learning",
        "cs.AI": "Artificial Intelligence",
        "quant-ph": "Quantum Physics",
        "astro-ph": "Astrophysics",
    }
    codes = {code for doc in catalog(ranker) for code in doc["categories"].split()}
    return Response(
        [
            {"code": code, "label": labels.get(code, code)}
            for code in sorted(codes | labels.keys())
        ]
    )


@api_view(["GET"])
def suggest(request):
    if "trie" not in _state:
        try:
            with _lock:
                get_ranker()
        except OSError:
            return Response({"detail": "Index unavailable."}, status=503)
    with _trie_lock:
        trie = _state.get("trie")
        if trie is None:
            return Response({"detail": "Index unavailable."}, status=503)
        suggestions = trie.suggest(request.GET.get("prefix", ""), limit=8)
    return Response({"suggestions": suggestions})


def paper_raw(ranker, paper_id, records):
    key = str(paper_id)
    if key in records:
        row = records[key]
        if (
            not row
            or row["status"] != "Published"
            or (not key.isdigit() and not row.get("arxiv"))
        ):
            raise KeyError
        raw = ranker.papers.raw(paper_id) if key.isdigit() else row
        return dict(raw, title=row["title"], abstract=row["text"])
    if key.isdigit():
        return ranker.papers.raw(paper_id)
    raise KeyError


@api_view(["GET"])
@indexed
def paper(request, ranker, paper_id):
    try:
        raw = paper_raw(ranker, paper_id, load()["records"])
    except KeyError:
        return Response({"detail": "Paper not found."}, status=404)
    return Response(dict(metadata(paper_id, raw), abstract=raw.get("abstract", "")))


@api_view(["GET"])
@indexed
def papers(request, ranker):
    raw_ids = [part.strip() for part in request.GET.get("ids", "").split(",") if part.strip()]
    if not raw_ids or len(raw_ids) > 50:
        return Response({"detail": "Provide up to 50 paper IDs."}, status=400)
    records = load()["records"]
    output = []
    for part in raw_ids:
        if part.isdigit():
            paper_id = int(part)
        else:
            try:
                paper_id = str(UUID(part))
            except ValueError:
                continue
        try:
            raw = paper_raw(ranker, paper_id, records)
        except (KeyError, IndexError):
            continue
        doc = metadata(paper_id, raw)
        output.append(
            {
                "id": doc["id"],
                "authors": doc.get("authors", ""),
                "abstract": raw.get("abstract", ""),
            }
        )
    return Response({"results": output})


@api_view(["POST"])
@permission_classes([Staff])
def add(request):
    if not isinstance(request.data, dict) or set(request.data) != {"url"}:
        return Response({"detail": "Provide an arXiv abstract URL."}, status=400)
    identifier = arxiv.identifier(request.data["url"])
    source = arxiv.fetch([identifier])[0]
    title, abstract, authors = source["title"], source["text"], source["authors"]
    with _lock, locked():
        ranker = get_ranker()
        if any(d.get("arxiv") == identifier for d in catalog(ranker)) or any(
            row and row.get("arxiv") == identifier for row in load()["records"].values()
        ):
            return Response({"detail": "Already indexed."}, status=409)
        store = _state["store"]
        if store is None:
            return Response(
                {"detail": "Dynamic addition requires barrels."}, status=503
            )
        try:
            doc_id = store.add_paper(
                title,
                abstract,
                authors,
                arxiv_id=identifier,
                categories=source["categories"],
                update_date=source["date"],
            )
        except ValueError as error:
            return Response({"detail": str(error)}, status=400)
        # bring every in-memory structure up to date with the new paper
        engine, trie = _state["engine"], _state["trie"]
        tokens, _ = tokenize_doc(title, abstract)
        new_words = {}
        for tok in set(tokens):
            wid = store.delta.get_word_id(tok)
            if tok not in engine.lexicon and wid is not None:
                engine.lexicon[tok] = wid
                new_words[wid] = tok
        with _trie_lock:
            for wid in sorted(new_words):
                trie.add(new_words[wid], wid)
        ranker.refresh()
        _state.pop("catalog", None)
        if _state["semantic"] is not None:
            _state["semantic"].sync()
    return Response({"id": doc_id, "status": "added"})
