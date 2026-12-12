# arXiv Index frontend

Run the existing FastAPI app from the repository root, in an environment with FastAPI and Uvicorn installed.

```sh
python -m uvicorn app.main:app --port 8000
```

In another terminal, start the React app.

```sh
cd frontend
npm ci
npm run dev
```

Vite proxies `/api` to the backend at `http://127.0.0.1:8000`. Set `ARXIV_API_PROXY` to use another local upstream. For a deployed build, configure your host to serve the SPA for frontend routes and forward `/api/*` to the API with the prefix removed. Alternatively, set the build-time `VITE_API_BASE_URL` for a backend that permits the browser origin.

## API and demo behavior

See the [backend inventory](BACKEND.md) for contracts, dependencies, and acceptance criteria.

| Area | Current frontend behavior |
| --- | --- |
| Basic search, pagination, suggestions, paper details | Uses `GET /search`, `GET /suggest`, and `GET /paper/{id}`. The current API returns fixtures. The UI identifies sample results and falls back to a labeled browser demo if the API is unavailable. |
| Filters, extra sort orders, subject browsing | Uses the browser demo index because these controls are absent from the API contract. The selected demo source is preserved in the result URL. Open `/search?source=demo&q=graph+neural+networks` to try it directly. |
| Meaning search | Sends the existing `semantic` mode to the API. The browser demo uses simple related-term matching. Neither path is a connected semantic index. |
| Reader, citations, and saves | Uses available metadata and abstracts. The first demo paper includes the reader preview from the Chort handoff. PDFs and originals appear when a record supplies a link. Saves stay in browser storage. |
| Staff sign-in | Open `/staff` with `staff@example.com` and password `demo`. The session is a browser demo. Account management is reserved for Django admin. |
| Pages | Add, edit, remove, and import pages in this tab. Published pages appear in demo search. Each page has an editor at `/staff/pages/:id`. Published pages have a reader at `/page/:id`. Views count reader opens in this tab, including reloads. Drafts stay in the directory. |

Bulk import at `/staff/import` accepts multiple UTF-8 text or Markdown files, using each filename without its extension as the title. Markdown is stored as plain text. JSON files contain an array of objects with required `title` and `text` strings and optional `status` (`Published` by default or `Draft`). See [the example](src/pages-example.json). The preview rejects empty fields and duplicate titles before saving the batch.

## Chort implementation handoff

The active artboards and tokens in `design/arxiv-index.chort/doc.json` matched Chort revision 518. The single staff Pages screen supersedes the original staff artboards.

The browser views add demo labels and reflect the selected data and current interaction state, so result counts, pagination, sample credentials, and directory rows differ from the frozen previews. The browser uses native form controls and localized date fields. Some canvas ornament and individual subject glyphs are simplified. Form labels, disclosure controls, and status messages reflow with available width.

## Checks

- `npm ci`, `npm run build`, and `npm run lint` from `frontend`
- Existing repository tests with `python -m pytest -q`
- Chromium interaction checks for API search, pagination, history, filtering and no-match recovery, focus restoration, reading progress, staff sign-in, page editing and bulk import, and API fallback
- Chromium renders at 320, 390, 768, and 1440 px compared with the exported desktop and mobile references
