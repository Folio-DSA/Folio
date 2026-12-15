# Folio API

Paths below are relative to Django. The browser uses the same-origin /api proxy. Endpoints have no trailing slash except Django admin.

## Search and reader

- GET /search accepts q, mode, page, sort, subject, author, venue, type, access, year, yearMatch and endYear. A blank query browses the corpus. Search returns total, page and up to ten results, each with paper metadata, id, title, abstract, snippet and score. Base IDs are numeric. Workspace additions use UUIDs.
- GET /search/titles accepts the same parameters and returns lightweight rows without authors, abstract or snippet. Follow with GET /papers?ids=1,2 to load authors and abstracts in one batch for the visible page. Up to 50 IDs are accepted per request.
- Sort by relevance, title, newest or oldest. Year comparisons before, after and between are inclusive. Where only update_date is available it supplies the displayed date and filter year. Page dates reflect edits.
- GET /search/count returns total using the same conditions. GET /subjects lists code and label pairs.
- GET /search/capabilities returns whether meaning search is available for the active index. Meaning search requires `glove.vec`, `glove.json`, `docvecs.f32` and `docvecs.json`; without them, mode=semantic returns 503 and the interface disables the Meaning mode. Build the files with `make semantic`; `make index` runs it automatically and downloads GloVe on first use.
- GET /paper/{id} returns metadata and an abstract. Result titles link to the source on arXiv. No PDF or paper body is retrieved.
- GET /suggest remains keyword-vocabulary based. Published workspace additions participate in keyword search; the optional semantic index embeds base-index papers and papers added through /add, not workspace overrides.
- POST /add accepts an arXiv abstract link in the url field for staff with a writable barrel index. Run one Django worker for dynamic paper writes. Restart after offline index replacement.

## Staff access

Create users and assign the Staff group in Django admin. Superusers also have access. No invitations or email setup are required.

1. GET /auth/session returns authenticated, username, admin and csrf. Keep cookies and send csrf as X-CSRFToken for writes including login.
2. POST /auth/login accepts username and password. Refresh the token after login.
3. POST /auth/change-password accepts old_password, new_password1 and new_password2.
4. POST /auth/logout ends the session.

## Staff index

- GET /staff/pages supports q (title, author or arXiv ID), page (1-based), and view (all, recent, pinned, edited, drafts or popular). Each result includes metadata and an abstract. Pages contain up to 20 results.
- POST /staff/pages/{id}/activity accepts action open, pin or unpin. Personal history keeps 50 distinct items. POST /pages/{id}/views counts public abstract opens separately.
- GET /staff/pages/{id} returns an editable paper. Pass its version in PATCH or DELETE. PATCH accepts title, abstract and status (Draft or Published).
- POST /staff/pages/import takes JSON with urls (1–25 arXiv abstract links) and optional status. Provide a fresh Idempotency-Key per batch and reuse it for retries. The server validates IDs, rejects duplicates, retrieves only Atom metadata from the arXiv API, and writes the batch atomically. Version suffixes resolve to the latest version.

Invalid input returns 400, missing staff sessions 401, forbidden actions and CSRF failures 403, unknown records 404, write conflicts 409 and unavailable indexes 503. When a page write returns 503 with saved data, the content file was saved. Reload before editing. Search retries stale index builds automatically. Operators can run python backend/manage.py rebuild_page_index.

## Deployment

Set DJANGO_DEBUG=0 and provide DJANGO_SECRET_KEY, DJANGO_ALLOWED_HOSTS and, where needed, DJANGO_TRUSTED_ORIGINS (comma-separated origins). Use HTTPS, preserve the host and serve collected static files under /static/. Development allows Vite on port 5173. Configure persistent writable storage for SQLITE_PATH, PAGE_INDEX_DIR and INDEX_DIR. The default paper index is data/indexes/full when present, otherwise data/indexes/mini.


## File storage

The active paper index supplies the base records. The matching `data/runtime/page-index/<index-name>/` directory holds content.json (paper metadata, abstracts, overrides, deletion markers and import receipts), staff-{id}.json (personal history and stars), views.json (reader counts) and published.json (derived keyword postings). Keep this directory with the corresponding index when backing up or rebuilding. Numeric document IDs must keep the same mapping. PAGE_INDEX_DIR can override the workspace location. File locking requires a POSIX filesystem.

Edits preserve original paper metadata and IDs. Drafts and deleted items are excluded from public retrieval. Keyword search uses the updated title and abstract. The optional semantic index does not embed overrides, and autocomplete still uses the base vocabulary. Stop the previous app before migrating. Migration 0002 exports existing SQLite page data and import receipts to the active workspace before dropping those tables. Legacy standalone pages without arXiv IDs stay archived outside public retrieval.


## Moving an existing installation

Stop the server and back up the database, generated indexes and workspaces together. The table shows the new defaults relative to the repository root. Move local files only if the destination is empty. Git already relocates the tracked datasets and mini index.

| Previous path | New path |
|---|---|
| `db.sqlite3` and any sidecar files | `data/runtime/db.sqlite3` and corresponding sidecars |
| `index/full/` | `data/indexes/full/` |
| `index/full/workspace/` | `data/runtime/page-index/full/` |
| `index/mini/workspace/` | `data/runtime/page-index/mini/` |

If you move the entire full index first, its workspace moves with it. Move that subdirectory to the runtime location next. Keep any older standalone `page-index/` separate until you identify its matching corpus. For an external `INDEX_DIR`, the default workspace remains its `workspace/` subdirectory. Explicit environment settings take precedence.

Run `make setup` and `make migrate` from the root. Rebuild derived workspace postings with `.venv/bin/python backend/manage.py rebuild_page_index` if needed.
