# arXiv Index frontend

Follow the [Django setup](../../README.md#running-the-app-from-a-fresh-clone) in the repository root, including migrations and administrator creation.

In another terminal, start the React app.

```sh
cd frontend
npm ci
npm run dev
```

Vite proxies `/api` to the backend at `http://127.0.0.1:8000`. Set `ARXIV_API_PROXY` to use another local upstream. In production, serve the SPA and proxy the API on the same origin. Forward /api/* to Django with the prefix removed. Keep the admin and static assets available to administrators.

## Data and sessions

See [the API contract](BACKEND.md). Search, filters, staff sign-in, editing, import and abstract previews use Django. Staff sign in at `/staff` with a username and password provided manually by an administrator. The editor requires the Staff group or a superuser account. A reader open counts as a view, including reloads. Editing a paper does not count.

Use `/search?source=demo&q=graph` for explicit sample data. Live errors stay visible. Bookmarks remain in browser storage.

Use Add paper to paste an arXiv abstract link. Bulk import at `/staff/import` accepts up to 25 links, one per line, pasted directly or loaded from a .txt file. Choose Draft for review or Published for immediate keyword search. Open the source via the arXiv ID. The workspace stores metadata and abstracts only.

Recently opened and Starred are personal. Recently edited and Drafts are shared. Most viewed ranks published records by public abstract opens, excluding staff previews.

## Chort implementation handoff

The active artboards and tokens in `design/arxiv-index.chort/doc.json` matched Chort revision 518. The single staff Pages screen supersedes the original staff artboards.

The browser views add demo labels and reflect the selected data and current interaction state, so result counts, pagination, and directory rows differ from the frozen previews. The browser uses native form controls and localized date fields. Some canvas ornament and individual subject glyphs are simplified. Form labels, disclosure controls, and status messages reflow with available width.

## Checks

- `npm ci`, `npm run build`, and `npm run lint` from `frontend`
- Existing repository tests with `python -m pytest -q`
- Chromium interaction checks for API search, pagination, history, filtering and no-match recovery, focus restoration, abstract display, staff sign-in, metadata editing and bulk import, and API errors
- Chromium renders at 320, 390, 768, and 1440 px compared with the exported desktop and mobile references
