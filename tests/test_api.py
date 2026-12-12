"""API tests. They build a tiny index in a temp folder and point INDEX_DIR at it."""
import os
import sys
import tempfile

_tmp = tempfile.TemporaryDirectory()
sys.path.insert(0, os.path.dirname(__file__))
from test_ranking import build                                   # noqa: E402
from test_semantic import make_semantic_files                    # noqa: E402
from engine.barrels import build_barrels                         # noqa: E402
from engine.glove import GloveVectors                            # noqa: E402
from engine.search import SearchEngine                           # noqa: E402
from engine.semantic import build_docvecs                        # noqa: E402
build(_tmp.name)
build_barrels(_tmp.name, target_bytes=2048)
make_semantic_files(_tmp.name)
_e = SearchEngine(_tmp.name, store_kind="plain")
build_docvecs(_tmp.name, _e, GloveVectors(_tmp.name))
_e.close()
os.environ["INDEX_DIR"] = _tmp.name

from fastapi.testclient import TestClient                        # noqa: E402
import app.main as app_main                                      # noqa: E402
from app.main import app                                         # noqa: E402
c = TestClient(app)


def test_search_shape_and_ranking():
    r = c.get("/search", params={"q": "graph"}).json()
    assert set(r) == {"total", "page", "results"}
    assert r["total"] == 3
    assert set(r["results"][0]) == {"id", "title", "snippet", "score"}
    assert r["results"][-1]["id"] == 0          # abstract-only match comes last


def test_search_pagination():
    r1 = c.get("/search", params={"q": "lorem", "page": 1}).json()
    r2 = c.get("/search", params={"q": "lorem", "page": 2}).json()
    assert len(r1["results"]) == 7 and r1["total"] == 7 and r2["results"] == []


def test_search_no_results_and_bad_mode():
    assert c.get("/search", params={"q": "zzzunknown"}).json()["results"] == []
    assert c.get("/search", params={"q": "x", "mode": "bad"}).status_code == 400


def test_suggest():
    assert c.get("/suggest", params={"prefix": "gra"}).json()["suggestions"] == ["graph"]
    assert c.get("/suggest", params={"prefix": "graph tr"}).json()["suggestions"] == ["graph tree", "graph trees"]
    assert c.get("/suggest", params={"prefix": "zzz"}).json()["suggestions"] == []
    assert c.get("/suggest").json()["suggestions"] == []


def test_paper():
    p = c.get("/paper/1").json()
    assert p["id"] == 1 and p["title"] == "Graph theory"
    assert set(p) == {"id", "title", "abstract", "authors", "categories", "date"}
    assert c.get("/paper/99999999").status_code == 404


def test_semantic_mode():
    r = c.get("/search", params={"q": "fruit", "mode": "semantic"}).json()
    assert set(r) == {"total", "page", "results"}
    assert {x["id"] for x in r["results"][:2]} == {8, 9}


def test_semantic_not_built_gives_503():
    c.get("/search", params={"q": "graph"})                 # opens the index
    saved = app_main._state["semantic"]
    app_main._state["semantic"] = None
    try:
        assert c.get("/search", params={"q": "fruit", "mode": "semantic"}).status_code == 503
    finally:
        app_main._state["semantic"] = saved


def test_add_paper_is_searchable_everywhere():
    n_before = c.get("/search", params={"q": "lorem"}).json()["total"]
    r = c.post("/add", json={"title": "Xylophotonics of fruit", "abstract": "Kiwi waveguides and graph structures.",
                             "authors": "Test Author"})
    assert r.status_code == 200
    new_id = r.json()["id"]
    assert r.json()["status"] == "added" and new_id >= 10
    # keyword search (a brand-new word) + ranking puts it first
    s = c.get("/search", params={"q": "xylophotonics"}).json()
    assert s["total"] == 1 and s["results"][0]["id"] == new_id
    # old data still works, new paper joins common words
    assert c.get("/search", params={"q": "lorem"}).json()["total"] == n_before
    assert c.get("/search", params={"q": "kiwi"}).json()["total"] == 3
    # paper page
    p = c.get(f"/paper/{new_id}").json()
    assert p["title"] == "Xylophotonics of fruit" and p["authors"] == "Test Author"
    # autocomplete knows the new word
    assert c.get("/suggest", params={"prefix": "xylo"}).json()["suggestions"] == ["xylophotonics"]
    # semantic search finds it ("fruit" + "kiwi" vectors)
    ids = [x["id"] for x in c.get("/search", params={"q": "kiwi", "mode": "semantic"}).json()["results"]]
    assert new_id in ids


def test_add_validation():
    assert c.post("/add", json={"title": "", "abstract": "x"}).status_code == 422
    assert c.post("/add", json={"title": " ", "abstract": ""}).status_code == 400


def test_added_papers_survive_a_restart():
    app_main._state.clear()                                  # like stopping and starting the server
    s = c.get("/search", params={"q": "xylophotonics"}).json()
    assert s["total"] == 1
    assert c.get("/suggest", params={"prefix": "xylo"}).json()["suggestions"] == ["xylophotonics"]
    ids = [x["id"] for x in c.get("/search", params={"q": "kiwi", "mode": "semantic"}).json()["results"]]
    assert s["results"][0]["id"] in ids
