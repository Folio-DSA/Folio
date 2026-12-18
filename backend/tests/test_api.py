"""Exercise the API with isolated, writable search indexes."""

import pytest
from rest_framework.test import APIClient
from engine.tests.test_ranking import build
from engine.tests.test_semantic import make_semantic_files

from apps.search import views as app_main
from apps.search.categories import subject_matches
from engine.indexing.barrels import build_barrels
from engine.semantic.glove import GloveVectors
from engine.retrieval.search import SearchEngine
from engine.semantic.semantic import build_docvecs

pytestmark = pytest.mark.django_db


@pytest.fixture
def c(settings, tmp_path, monkeypatch, admin_user):
    settings.PAGE_INDEX = tmp_path / "pages"
    monkeypatch.setattr(
        app_main.arxiv,
        "fetch",
        lambda ids: [
            dict(
                arxiv=ids[0],
                title="Xylophotonics of fruit",
                text="Kiwi waveguides and graph structures.",
                authors="Test Author",
                categories="cs.AI",
                date="2024-01-01",
            )
        ],
    )
    directory = str(tmp_path)
    build(directory)
    build_barrels(directory, target_bytes=2048)
    make_semantic_files(directory)
    engine = SearchEngine(directory, store_kind="plain")
    build_docvecs(directory, engine, GloveVectors(directory))
    engine.close()
    monkeypatch.setenv("INDEX_DIR", directory)
    monkeypatch.setattr(app_main, "_state", {})
    client = APIClient()
    client.force_authenticate(user=admin_user)
    yield client
    app_main.close_index()


def test_search_shape_and_ranking(c):
    r = c.get("/search", data={"q": "graph"}).json()
    assert set(r) == {"total", "page", "results", "elapsed"}
    assert r["total"] == 3
    assert set(r["results"][0]) >= {"id", "title", "abstract", "snippet", "score"}
    first = r["results"][0]
    assert first["abstract"] == c.get(f"/paper/{first['id']}").json()["abstract"]
    assert r["results"][-1]["id"] == 0  # abstract-only match comes last


def test_search_pagination(c):
    r1 = c.get("/search", data={"q": "lorem", "page": 1}).json()
    r2 = c.get("/search", data={"q": "lorem", "page": 2}).json()
    assert len(r1["results"]) == 7 and r1["total"] == 7 and r2["results"] == []


def test_search_no_results_and_bad_mode(c):
    assert c.get("/search", data={"q": "zzzunknown"}).json()["results"] == []
    assert c.get("/search", data={"q": "x", "mode": "bad"}).status_code == 400


def test_suggest(c):
    assert c.get("/suggest", data={"prefix": "gra"}).json()["suggestions"] == ["graph"]
    assert c.get("/suggest", data={"prefix": "graph tr"}).json()["suggestions"] == [
        "graph tree",
        "graph trees",
    ]
    assert c.get("/suggest", data={"prefix": "zzz"}).json()["suggestions"] == []
    assert c.get("/suggest").json()["suggestions"] == []


def test_suggest_does_not_wait_for_search_lock(c):
    c.get("/search", data={"q": "graph"})  # opens the index first

    class DenyLock:
        def __enter__(self):
            raise AssertionError("suggest must not take the global search lock")

        def __exit__(self, *args):
            pass

    original = app_main._lock
    app_main._lock = DenyLock()
    try:
        assert c.get("/suggest", data={"prefix": "gra"}).json()["suggestions"] == ["graph"]
    finally:
        app_main._lock = original


def test_subjects_and_human_readable_filter(c):
    rows = c.get("/subjects").json()
    by_code = {row["code"]: row["label"] for row in rows}
    assert by_code["cs.AI"] == "Artificial Intelligence"
    assert by_code["cs.LG"] == "Machine Learning"
    assert subject_matches("cs.LG", "Machine Learning")
    assert subject_matches("cs.LG", "machine")
    assert subject_matches("math.DG", "differential geometry")
    assert not subject_matches("cs.AI", "Machine Learning")
    assert c.get("/search", data={"q": "graph", "subject": "Machine Learning"}).status_code == 200
    assert c.get("/search", data={"q": "graph", "subject": "machine"}).status_code == 200


def test_search_combines_indexed_and_published_uuid_records(c):
    key = c.post(
        "/staff/pages/import",
        {"urls": ["https://arxiv.org/abs/1706.03762"], "status": "Published"},
        format="json",
    ).json()["ids"][0]
    assert not key.isdigit()
    r = c.get("/search", data={"q": "graph"})
    assert r.status_code == 200
    assert any(row["id"] == key for row in r.json()["results"])
    titles = c.get("/search/titles", data={"q": "graph"})
    assert titles.status_code == 200
    assert any(row["id"] == key for row in titles.json()["results"])


def test_paper(c):
    p = c.get("/paper/1").json()
    assert p["id"] == 1 and p["title"] == "Graph theory"
    assert set(p) >= {"id", "title", "abstract", "authors", "categories", "date"}
    assert c.get("/paper/99999999").status_code == 404


def test_semantic_mode(c):
    assert c.get("/search/capabilities").json() == {"semantic": True}
    r = c.get("/search", data={"q": "fruit", "mode": "semantic"}).json()
    assert set(r) == {"total", "page", "results", "elapsed"}
    assert {x["id"] for x in r["results"][:2]} == {8, 9}
    match = next(x for x in r["results"] if x["id"] == 8)["semantic_match"]
    titles = c.get("/search/titles", data={"q": "fruit", "mode": "semantic"}).json()
    title = next(x for x in titles["results"] if x["id"] == 8)
    assert title["semantic_match"] == match
    assert "abstract" not in title and "authors" not in title
    assert match[0]["term"] == "fruit" and match[0]["known"]
    assert {item["term"] for item in match[0]["related"]} & {"kiwi", "mango"}
    assert all("exact" in item for item in match[0]["related"])
    keyword = c.get("/search", data={"q": "graph"}).json()
    assert all("semantic_match" not in x for x in keyword["results"])


def test_semantic_not_built_gives_503(c):
    c.get("/search", data={"q": "graph"})  # opens the index
    saved = app_main._state["semantic"]
    app_main._state["semantic"] = None
    try:
        assert c.get("/search/capabilities").json() == {"semantic": False}
        response = c.get("/search", data={"q": "fruit", "mode": "semantic"})
        assert response.status_code == 503
        assert response.json()["detail"] == "Meaning search is not available for this index."
    finally:
        app_main._state["semantic"] = saved


def test_corrupt_semantic_files_disable_meaning_without_breaking_search(
    c, tmp_path
):
    app_main.close_index()
    (tmp_path / "glove.json").write_text("{broken", encoding="utf8")
    assert c.get("/search/capabilities").json() == {"semantic": False}
    assert c.get("/search", data={"q": "graph"}).status_code == 200


def test_add_paper_is_searchable_everywhere(c):
    n_before = c.get("/search", data={"q": "lorem"}).json()["total"]
    r = c.post("/add", data={"url": "https://arxiv.org/abs/1706.03762"})
    assert r.status_code == 200
    new_id = r.json()["id"]
    assert r.json()["status"] == "added" and new_id >= 10
    # keyword search (a brand-new word) + ranking puts it first
    s = c.get("/search", data={"q": "xylophotonics"}).json()
    assert s["total"] == 1 and s["results"][0]["id"] == new_id
    filtered = c.get(
        "/search", data={"q": "xylophotonics", "subject": "Artificial Intelligence"}
    ).json()
    assert filtered["total"] == 1 and filtered["results"][0]["id"] == new_id
    # old data still works, new paper joins common words
    assert c.get("/search", data={"q": "lorem"}).json()["total"] == n_before
    assert c.get("/search", data={"q": "kiwi"}).json()["total"] == 3
    # paper page
    p = c.get(f"/paper/{new_id}").json()
    assert p["title"] == "Xylophotonics of fruit" and p["authors"] == "Test Author"
    # autocomplete knows the new word
    assert c.get("/suggest", data={"prefix": "xylo"}).json()["suggestions"] == [
        "xylophotonics"
    ]
    # semantic search finds it ("fruit" + "kiwi" vectors)
    ids = [
        x["id"]
        for x in c.get("/search", data={"q": "kiwi", "mode": "semantic"}).json()[
            "results"
        ]
    ]
    assert new_id in ids


def test_add_validation(c):
    assert c.post("/add", data={"title": "", "abstract": "x"}).status_code == 400
    assert c.post("/add", data={"title": " ", "abstract": ""}).status_code == 400


def test_added_papers_survive_a_restart(c):
    c.post("/add", data={"url": "https://arxiv.org/abs/1706.03762"})
    app_main.close_index()
    s = c.get("/search", data={"q": "xylophotonics"}).json()
    assert s["total"] == 1
    assert c.get("/suggest", data={"prefix": "xylo"}).json()["suggestions"] == [
        "xylophotonics"
    ]
    ids = [
        x["id"]
        for x in c.get("/search", data={"q": "kiwi", "mode": "semantic"}).json()[
            "results"
        ]
    ]
    assert s["results"][0]["id"] in ids


def test_titles_then_paper_details(c):
    r = c.get("/search/titles", data={"q": "graph"}).json()
    assert set(r) == {"total", "page", "results", "elapsed"}
    first = r["results"][0]
    assert {"id", "title", "score"} <= set(first)
    assert not {"abstract", "authors", "snippet"} & set(first)
    ids = ",".join(str(row["id"]) for row in r["results"])
    details = c.get("/papers", data={"ids": ids}).json()["results"]
    by_id = {str(row["id"]): row for row in details}
    assert set(by_id) == {str(row["id"]) for row in r["results"]}
    assert by_id[str(first["id"])]["abstract"] == c.get(f"/paper/{first['id']}").json()["abstract"]
    assert c.get("/papers").status_code == 400
