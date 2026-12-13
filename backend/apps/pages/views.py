import hashlib
import json
from uuid import uuid4

from django.http import Http404
from django.utils.timezone import now
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.auth import Session, Staff
from apps.search.views import _lock, catalog, get_ranker, indexed

from . import arxiv
from .index import editing, increment, load, locked, read, snapshot, view_counts, write


def lookup(data, ranker, key, published=False):
    records = data["records"]
    if key in records:
        row = records[key]
    elif (
        key.isdigit()
        and key.isascii()
        and len(key) <= 12
        and str(int(key)) == key
        and int(key) < ranker.papers.num_docs
    ):
        raw = ranker.papers.raw(int(key))
        row = dict(
            id=key,
            title=raw["title"],
            text=raw.get("abstract", ""),
            status="Published",
            version=1,
            updatedAt=raw.get("update_date"),
        )
    else:
        row = None
    if (
        not row
        or (not key.isdigit() and not row.get("arxiv"))
        or (published and row["status"] != "Published")
    ):
        raise Http404
    counts = data["_counts"] if "_counts" in data else view_counts(data)
    doc = catalog(ranker)[int(key)] if key.isdigit() else row
    return dict(
        row,
        views=counts.get(key, 0),
        kind="paper",
        **{k: doc.get(k, "") for k in ("authors", "arxiv", "categories", "date")},
    )


def titles(data, ranker):
    for key, row in data["records"].items():
        if row and (key.isdigit() or row.get("arxiv")):
            yield key, row["title"]
    for doc in catalog(ranker):
        key = str(doc["id"])
        if key not in data["records"]:
            yield key, doc["title"]


def new_record(fields, user):
    stamp = now().isoformat()
    return dict(
        id=str(uuid4()),
        **fields,
        version=1,
        createdAt=stamp,
        updatedAt=stamp,
        createdBy=user.pk,
        updatedBy=user.pk,
    )


def validate(row, prefix=""):
    def fail(message):
        raise ValidationError({"detail": prefix + message})

    if not isinstance(row, dict) or row.keys() - {"title", "text", "status"}:
        fail("Expected a page with title, text and optional status.")
    for name in ("title", "text"):
        if (
            not isinstance(row.get(name), str)
            or not row[name].strip()
            or "\0" in row[name]
        ):
            fail(f"Invalid {name}.")
    title = row["title"].strip()
    if len(title) > 2048:
        fail("Title exceeds 2048 characters.")
    status = row.get("status", "Published")
    if status not in ("Published", "Draft"):
        fail("Use Draft or Published.")
    return dict(title=title, text=row["text"].strip(), status=status)


def saved(data, code=200):
    try:
        snapshot()
    except OSError:
        return Response(
            {
                "detail": "Saved, but indexing failed. Rebuild the page index.",
                "saved": data,
            },
            status=503,
        )
    return Response(data, status=code)


def preferences(user):
    return read(f"staff-{user.pk}.json", {"recent": [], "pinned": []})


@api_view(["POST"])
@permission_classes([Staff])
@indexed
def activity(request, ranker, pk):
    lookup(load(), ranker, pk)
    action = request.data.get("action")
    if action not in ("open", "pin", "unpin"):
        raise ValidationError({"detail": "Invalid action."})
    with locked():
        prefs = preferences(request.user)
        name = "recent" if action == "open" else "pinned"
        items = [key for key in prefs[name] if key != pk]
        if action != "unpin":
            items.insert(0, pk)
        prefs[name] = items[:50] if name == "recent" else items
        write(f"staff-{request.user.pk}.json", prefs)
    return Response(prefs)


@api_view(["GET"])
@permission_classes([Staff])
@indexed
def directory(request, ranker):
    data = load()
    counts = data["_counts"] = view_counts(data)
    query = request.GET.get("q", "").strip().casefold()
    section = request.GET.get("view", "all")
    try:
        page = int(request.GET.get("page", 1))
        if page < 1 or section not in (
            "all",
            "drafts",
            "recent",
            "pinned",
            "edited",
            "popular",
        ):
            raise ValueError
    except ValueError:
        raise ValidationError({"detail": "Invalid page or view."})
    prefs = preferences(request.user)
    rows = data["records"]
    docs = catalog(ranker)
    available = dict(titles(data, ranker))
    drafts = {
        key
        for key, row in rows.items()
        if row and row["status"] == "Draft" and key in available
    }
    if section in prefs:
        keys = [k for k in prefs[section] if k in available]
    elif section in ("drafts", "edited"):
        keys = sorted(
            (
                k
                for k in available
                if k in rows and (section == "edited" or k in drafts)
            ),
            key=lambda k: rows[k]["updatedAt"],
            reverse=True,
        )
    elif section == "popular":
        keys = sorted(
            (k for k in counts if counts[k] and k in available and k not in drafts),
            key=counts.get,
            reverse=True,
        )
    else:
        keys = list(available)
    if query:

        def contains(k):
            doc = docs[int(k)] if k.isdigit() else rows[k]
            return (
                query in available[k].casefold()
                or query in doc.get("authors", "").casefold()
                or query in doc.get("arxiv", "").casefold()
            )

        keys = [k for k in keys if contains(k)]
    start = (page - 1) * 20
    results = [lookup(data, ranker, k) for k in keys[start : start + 20]]
    for row in results:
        row["abstract"] = row.pop("text")
    return Response(
        dict(
            total=len(keys),
            page=page,
            results=results,
            library=len(available),
            drafts=len(drafts),
            pinned=prefs["pinned"],
            username=request.user.username,
        )
    )


def duplicate(data, docs, ids):
    found = {
        doc.get("arxiv"): str(doc["id"])
        for doc in docs
        if doc.get("arxiv") in ids and data["records"].get(str(doc["id"]), True)
    }
    found.update(
        {
            r["arxiv"]: k
            for k, r in data["records"].items()
            if r and r.get("arxiv") in ids
        }
    )
    if found:
        return Response({"detail": "Already indexed: " + ", ".join(found)}, status=409)


@api_view(["POST"])
@permission_classes([Staff])
def ingest(request):
    if not isinstance(request.data, dict) or set(request.data) - {"urls", "status"}:
        raise ValidationError({"detail": "Expected arXiv links."})
    urls = request.data.get("urls")
    status = request.data.get("status", "Published")
    if (
        not isinstance(urls, list)
        or not 1 <= len(urls) <= 25
        or status not in ("Draft", "Published")
    ):
        raise ValidationError(
            {"detail": "Provide 1–25 arXiv links and a valid status."}
        )
    ids = [arxiv.identifier(url) for url in urls]
    unique = set(ids)
    if len(unique) != len(ids):
        raise ValidationError({"detail": "Duplicate arXiv ID in this batch."})
    token = request.headers.get("Idempotency-Key")
    digest = hashlib.sha256(
        json.dumps([request.user.pk, token, ids, status]).encode()
    ).hexdigest()
    try:
        with _lock:
            docs = catalog(get_ranker())
        data = load()
        if token and digest in data["batches"]:
            return saved(data["batches"][digest])
        conflict = duplicate(data, docs, unique)
        if conflict:
            return conflict
        records = arxiv.fetch(ids)
        with _lock, editing() as data:
            docs = catalog(get_ranker())
            if token and digest in data["batches"]:
                return Response(data["batches"][digest])
            conflict = duplicate(data, docs, unique)
            if conflict:
                return conflict
            keys = []
            for fields in records:
                row = new_record(dict(fields, status=status), request.user)
                data["records"][row["id"]] = row
                keys.append(row["id"])
            result = {"ids": keys, "count": len(keys)}
            if token:
                data["batches"][digest] = result
        return saved(result, 201)
    except OSError:
        return Response({"detail": "Index unavailable."}, status=503)


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([Staff])
@indexed
def detail(request, ranker, pk):
    if request.method == "GET":
        row = lookup(load(), ranker, pk)
        row["abstract"] = row.pop("text")
        return Response(row)
    with editing() as data:
        row = lookup(data, ranker, pk)
        if (
            not isinstance(request.data, dict)
            or request.data.get("version") != row["version"]
        ):
            return Response(
                {"detail": "Content changed. Reload before editing."}, status=409
            )
        if request.method == "DELETE":
            data["records"][pk] = None
            result = {"deleted": True}
        else:
            fields = {key: row[key] for key in ("title", "text", "status")}
            if set(request.data) - {"title", "abstract", "status", "version"}:
                raise ValidationError(
                    {"detail": "Only title, abstract and status are editable."}
                )
            fields.update(request.data)
            if "abstract" in fields:
                fields["text"] = fields.pop("abstract")
            fields.pop("version")
            fields = validate(fields)
            title = fields["title"].casefold()
            if title != row["title"].casefold() and any(
                t.casefold() == title for _, t in titles(data, ranker)
            ):
                return Response({"detail": "Duplicate title."}, status=409)
            row.pop("views")
            row.update(
                fields,
                version=row["version"] + 1,
                updatedBy=request.user.pk,
                updatedAt=now().isoformat(),
            )
            data["records"][pk] = row
            result = lookup(data, ranker, pk)
            result["abstract"] = result.pop("text")
    return saved(result)


@api_view(["POST"])
@indexed
def views(request, ranker, pk):
    Session().enforce_csrf(request)
    lookup(load(), ranker, pk, True)
    if not increment(pk):
        raise Http404
    return Response({"counted": True})
