"""Atomic file overlay for edits, tombstones, new documents and view counts."""

import fcntl
import json
import os
from collections import Counter, defaultdict
from contextlib import contextmanager
from tempfile import NamedTemporaryFile

from django.conf import settings

from engine.tokenizer import tokenize


def read(name, default):
    try:
        return json.loads((settings.PAGE_INDEX / name).read_text(encoding="utf8"))
    except FileNotFoundError:
        return default
    except ValueError as exc:
        raise OSError(f"Invalid {name}") from exc


def write(name, data):
    root = settings.PAGE_INDEX
    root.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile("w", dir=root, delete=False) as temp:
        json.dump(data, temp)
        temp.flush()
        os.fsync(temp.fileno())
    os.replace(temp.name, root / name)


def load():
    return read("content.json", {"records": {}, "views": {}, "batches": {}})


@contextmanager
def locked():
    settings.PAGE_INDEX.mkdir(parents=True, exist_ok=True)
    with (settings.PAGE_INDEX / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


@contextmanager
def editing():
    with locked():
        data = load()
        yield data
        write("content.json", data)


def view_counts(data):
    return read("views.json", data["views"])


def increment(key):
    with locked():
        data = load()
        if (
            key in data["records"]
            and (data["records"][key] or {}).get("status") != "Published"
        ):
            return False
        counts = view_counts(data)
        counts[key] = counts.get(key, 0) + 1
        write("views.json", counts)
        return True


def snapshot(force=False, data=None):
    records = (data or load())["records"]
    versions = {
        key: row["version"]
        for key, row in records.items()
        if row and (key.isdigit() or row.get("arxiv")) and row["status"] == "Published"
    }
    if not force:
        index = read("published.json", {})
        if index.get("versions") == versions:
            return index
    postings = defaultdict(dict)
    for key in versions:
        row = records[key]
        for term, count in Counter(tokenize(row["title"] + " " + row["text"])).items():
            postings[term][key] = count
    index = {"versions": versions, "postings": postings}
    write("published.json", index)
    return index


def matches(query, data):
    index = snapshot(data=data)
    terms = set(tokenize(query))
    if query and not terms:
        return
    candidates = set(index["versions"])
    for term in terms:
        candidates.intersection_update(index["postings"].get(term, {}))
    for key in candidates:
        yield data["records"][key], sum(index["postings"][word][key] for word in terms)
