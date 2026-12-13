import pytest
from django.contrib.auth.models import Group, User
from rest_framework.test import APIClient

from apps.pages import arxiv
from apps.pages.index import load
from apps.search import views

pytestmark = pytest.mark.django_db


@pytest.fixture
def client(tmp_path, settings, monkeypatch):
    settings.PAGE_INDEX = tmp_path
    monkeypatch.setattr(
        arxiv,
        "fetch",
        lambda ids: [
            dict(
                title="Xyzzytest",
                text="Example abstract",
                arxiv=key,
                authors="Example Author",
                categories="cs.AI",
                date="2020-01-01",
            )
            for key in ids
        ],
    )
    monkeypatch.setattr(views, "_state", {})
    monkeypatch.setenv("INDEX_DIR", str(settings.BASE_DIR / "data/indexes/mini"))
    user = User.objects.create_user("editor", password="secret1234")
    user.groups.add(Group.objects.get(name="Staff"))
    c = APIClient(enforce_csrf_checks=True)
    assert c.get("/staff/pages").status_code == 401
    login = dict(username="editor", password="secret1234")
    assert c.post("/auth/login", login).status_code == 403
    c.credentials(HTTP_X_CSRFTOKEN=c.get("/auth/session").json()["csrf"])
    response = c.post("/auth/login", login, format="json")
    assert response.cookies["sessionid"]["httponly"]
    c.credentials(HTTP_X_CSRFTOKEN=response.json()["csrf"])
    yield c
    if "ranker" in views._state:
        views._state["ranker"].close()
        views._state["engine"].close()


def test_pages(client):
    c = client
    key = c.post(
        "/staff/pages/import",
        {"urls": ["https://arxiv.org/abs/1706.03762"], "status": "Draft"},
        format="json",
    ).json()["ids"][0]
    url = "/paper/" + key
    editor = "/staff/pages/" + key
    assert c.get(url).status_code == 404
    assert c.get("/search/count?q=xyzzytest").json()["total"] == 0
    assert (
        c.patch(
            editor, {"status": "Published", "version": 1}, format="json"
        ).status_code
        == 200
    )
    assert c.patch(editor, {"version": 1}, format="json").status_code == 409
    assert c.get("/search?q=xyzzytest").json()["results"][0]["kind"] == "paper"
    assert c.get(editor).json()["views"] == 0
    assert c.post("/pages/" + key + "/views").status_code == 200
    assert c.get(editor).json()["views"] == 1
    assert (
        c.patch(editor, {"title": "Changed", "version": 2}, format="json").status_code
        == 200
    )
    assert c.get("/search/count?q=xyzzytest").json()["total"] == 0
    assert (
        c.patch(editor, {"status": "Draft", "version": 3}, format="json").status_code
        == 200
    )
    assert c.get(url).status_code == 404
    assert c.delete(editor, {"version": 4}, format="json").status_code == 200
    assert not any(load()["records"].values())
    assert c.post("/auth/logout").status_code == 200
    assert c.get("/staff/pages").status_code == 401


def test_batch(client):
    def send(*urls):
        return client.post(
            "/staff/pages/import",
            {"urls": urls},
            format="json",
            HTTP_IDEMPOTENCY_KEY="test",
        )

    first = "https://arxiv.org/abs/1706.03762"
    second = "https://arxiv.org/abs/math/0309136"
    assert send(first, first + "v1").status_code == 400
    assert send(first, "https://example.org/abs/1234.5678").status_code == 400
    assert not load()["records"]
    assert send(first, second).json()["count"] == 2
    assert send(first, second).status_code == 200
    assert send(first).status_code == 409
    assert len(load()["records"]) == 2
    item = client.get("/search?q=xyzzytest&subject=cs.AI").json()["results"][0]
    result = client.get("/paper/" + item["id"]).json()
    assert (
        result["abstract"] == "Example abstract"
        and "sections" not in result
        and "pdf" not in result
    )


def test_workspace(client, admin_user):
    for action in ("pin", "open"):
        assert (
            client.post(
                "/staff/pages/0/activity", {"action": action}, format="json"
            ).status_code
            == 200
        )
    for section in ("pinned", "recent"):
        assert (
            client.get("/staff/pages?view=" + section).json()["results"][0]["id"] == "0"
        )
    assert client.get("/staff/pages?view=popular").json()["total"] == 0
    assert client.post("/pages/0/views").status_code == 200
    assert client.get("/staff/pages?view=popular").json()["total"] == 1
    client.force_authenticate(user=admin_user)
    assert client.get("/staff/pages?view=recent").json()["total"] == 0
    assert client.get("/staff/pages?view=pinned").json()["total"] == 0


def test_browse(client):
    f = "?subject=cs&year=2000&sort=title"
    data = client.get("/search" + f).json()
    assert data["total"] == client.get("/search/count" + f).json()["total"] > 0
    assert client.get("/search?year=2020&endYear=2001").status_code == 400
    assert client.get("/search?page=0").status_code == 400


def test_permissions_and_password(client):
    response = client.post(
        "/auth/change-password",
        {
            "old_password": "secret1234",
            "new_password1": "Uncommon-test-password!82",
            "new_password2": "Uncommon-test-password!82",
        },
    )
    assert response.status_code == 200
    assert client.get("/auth/session").json()["authenticated"]
    assert client.get("/admin/").status_code == 302
    user = User.objects.get(username="editor")
    user.groups.clear()
    assert client.get("/staff/pages").status_code == 403
    assert client.post("/add", {"title": "invalid"}).status_code == 403


def test_last_admin(admin_client, admin_user):
    path = f"/admin/auth/user/{admin_user.pk}/delete/"
    assert admin_client.post(path, {"post": "yes"}).status_code == 403
    assert User.objects.filter(pk=admin_user.pk).exists()


def test_index_recovery(client, monkeypatch):
    from apps.pages import views as pages

    def unavailable():
        raise OSError()

    monkeypatch.setattr(pages, "snapshot", unavailable)
    result = client.post(
        "/staff/pages/import",
        {"urls": ["https://arxiv.org/abs/1706.03762"]},
        format="json",
    )
    assert result.status_code == 503
    assert len(load()["records"]) == 1
    assert client.get("/search/count?q=xyzzytest").json()["total"] == 1


def test_manage_base_index(client):
    c = client
    directory = c.get("/staff/pages").json()
    assert directory["total"] == 100 and len(directory["results"]) == 20
    assert c.get("/staff/pages?page=2").json()["results"][0]["id"] == "20"
    assert c.get("/staff/pages?view=drafts").json()["total"] == 0
    original = c.get("/paper/0").json()
    url = "/staff/pages/0"
    assert c.get(url).json()["title"] == original["title"]
    assert (
        c.patch(
            url, {"title": "Newuniquetoken", "version": 1}, format="json"
        ).status_code
        == 200
    )
    assert c.get("/search?q=newuniquetoken").json()["results"][0]["id"] == 0
    assert c.get("/staff/pages?q=newuniquetoken").json()["total"] == 1
    assert c.get("/paper/0").json()["authors"] == original["authors"]
    c.patch(url, {"status": "Draft", "version": 2}, format="json")
    assert c.get("/paper/0").status_code == 404
    assert c.get("/search/count").json()["total"] == 99
    assert c.delete(url, {"version": 3}, format="json").status_code == 200
    assert c.get("/staff/pages").json()["total"] == 99
    assert views.get_ranker().papers.raw(0)["title"] == original["title"]
