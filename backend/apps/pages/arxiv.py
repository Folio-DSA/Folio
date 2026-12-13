"""Fetch only Atom metadata from a fixed arXiv API endpoint."""

import re
import time
from threading import Lock
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

from rest_framework.exceptions import APIException, ValidationError


class SourceUnavailable(APIException):
    status_code = 503
    default_detail = "arXiv metadata is unavailable. Try again later."


_gate = Lock()
_next = 0.0


def identifier(url):
    match = re.fullmatch(
        r"https?://(?:www\.)?arxiv\.org/abs/(\d{4}\.\d{4,5}|[a-zA-Z.-]+/\d{7})(?:v\d+)?/?",
        str(url).strip(),
    )
    if not match:
        raise ValidationError(
            {
                "detail": "Enter an arXiv abstract URL such as https://arxiv.org/abs/1706.03762."
            }
        )
    return match[1]


def fetch(ids):
    global _next
    url = "https://export.arxiv.org/api/query?id_list=" + ",".join(ids)
    if len(ids) > 10:
        url += "&max_results=" + str(len(ids))
    try:
        with _gate:
            time.sleep(max(0, _next - time.monotonic()))
            try:
                with urlopen(
                    Request(url, headers={"User-Agent": "Folio-CS250/1.0"}), timeout=12
                ) as response:
                    xml = response.read(4_000_000)
            finally:
                _next = time.monotonic() + 3
        root = ET.fromstring(xml)
    except (OSError, ET.ParseError) as exc:
        raise SourceUnavailable() from exc
    results = {}
    for entry in root.findall("{*}entry"):
        key = re.sub(r"v\d+$", "", entry.findtext("{*}id", "").split("/abs/")[-1])
        if key not in ids:
            continue
        title = " ".join(entry.findtext("{*}title", "").split())
        abstract = " ".join(entry.findtext("{*}summary", "").split())
        if not title or not abstract:
            raise SourceUnavailable()
        results[key] = dict(
            arxiv=key,
            title=title,
            text=abstract,
            date=entry.findtext("{*}published", "")[:10],
            authors=", ".join(a.text or "" for a in entry.findall("{*}author/{*}name")),
            categories=" ".join(
                c.get("term", "") for c in entry.findall("{*}category")
            ),
        )
    missing = set(ids) - results.keys()
    if missing:
        raise ValidationError(
            {"detail": "No arXiv record for " + ", ".join(sorted(missing))}
        )
    return [results[key] for key in ids]
