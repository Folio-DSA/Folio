from django.contrib import admin
from django.urls import path

from apps.accounts import views as accounts
from apps.pages import views as pages
from apps.search import views as search

urlpatterns = [
    path("admin/", admin.site.urls),
    path("auth/session", accounts.session),
    path("auth/login", accounts.login),
    path("auth/logout", accounts.logout),
    path("auth/change-password", accounts.change_password),
    path("search", search.search),
    path("search/capabilities", search.capabilities),
    path("search/count", search.search, {"count": True}),
    path("search/titles", search.search, {"titles": True}),
    path("papers", search.papers),
    path("subjects", search.subjects),
    path("paper/<int:paper_id>", search.paper),
    path("paper/<uuid:paper_id>", search.paper),
    path("suggest", search.suggest),
    path("add", search.add),
    path("staff/pages", pages.directory),
    path("staff/pages/import", pages.ingest),
    path("staff/pages/<str:pk>", pages.detail),
    path("staff/pages/<str:pk>/activity", pages.activity),
    path("pages/<str:pk>/views", pages.views),
]
