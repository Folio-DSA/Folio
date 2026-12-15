# arXiv Index frontend

Follow the [Django setup](../README.md#quick-start) in the repository root, including migrations and administrator creation.

In another terminal, start the React app.

```sh
cd frontend
npm ci
npm run dev
```

Vite uses `/api` locally and proxies to Django at `http://127.0.0.1:8000`. Optional overrides belong in `frontend/.env.local` (copy `.env.example` from that directory). Restart Vite after changes. Production builds read `frontend/.env.production` and send cookies to the configured API. Build environment variables have priority. Keep secrets out of all `VITE_*` variables. For a local production preview with the Vite proxy, build with `VITE_API_BASE_URL=/api npm run build` from `frontend/`.

## Source layout

The React entry point is `frontend/src/main.tsx`. Shared controls and page decoration live in `components/`, common API and navigation utilities in `lib/`, and global styles in `styles/`. The `features/` directory groups search, paper rendering and staff workflows with their styles.

Visitors and staff use the same search endpoint and result component. Staff collection tabs browse the directory. A submitted query searches published papers across the index and loads management details separately.

## Data and sessions

See [the API contract](backend.md). Search, filters, staff sign-in, editing, import and abstract previews use Django. The page checks `/search/capabilities` and disables Meaning mode when the active index has no semantic vectors. Staff sign in at `/staff` with a username and password provided manually by an administrator. The editor requires the Staff group or a superuser account. A reader open counts as a view, including reloads. Editing a paper does not count.

Use `/search?source=demo&q=graph` for explicit sample data. Live errors stay visible. Staff stars are personal and available in the workspace.

Use Add paper to paste an arXiv abstract link. Bulk import at `/staff/import` accepts up to 25 links, one per line, pasted directly or loaded from a .txt file. Choose Draft for review or Published for immediate keyword search. Open the source via the arXiv ID. The workspace stores metadata and abstracts only.

Recently opened and Starred are personal. Recently edited and Drafts are shared. Most viewed ranks published records by public abstract opens, excluding staff previews.

## Chort implementation handoff

The active artboards and tokens in `docs/design/arxiv-index.chort/doc.json` matched Chort revision 518. The single staff Pages screen supersedes the original staff artboards.

The browser views add demo labels and reflect the selected data and current interaction state, so result counts, pagination, and directory rows differ from the frozen previews. The browser uses native form controls and localized date fields. Some canvas ornament and individual subject glyphs are simplified. Form labels, disclosure controls, and status messages reflow with available width.

## Checks

- `npm ci`, `npm run build`, and `npm run lint` from `frontend`
- Existing repository tests with `make test`
- Chromium interaction checks for API search, pagination, history, filtering and no-match recovery, focus restoration, abstract display, staff sign-in, metadata editing and bulk import, and API errors
- Chromium renders at 320, 390, 768, and 1440 px compared with the exported desktop and mobile references
