# Backend inventory

This inventory covers the public search and reader and the staff workspace. Paths below are relative to FastAPI. In the browser, the default base is `/api`.

## 1. Replace the public fixtures

| UI capability | Current behavior | Backend work and acceptance criteria |
| --- | --- | --- |
| Keyword search and pagination | `GET /search?q=&mode=&page=` returns the same 35 fixture papers for every valid query. | Connect the existing `SearchEngine` and configured index. Keep `{ total, page, results }`, stable ordering across requests, and the current page size of 10 unless the client and server agree on a replacement. Return an accurate pre-pagination total and an empty list for zero matches. Include IDs, titles, snippets, scores, and enough display metadata (authors, date, categories, venue, type) to remove the current extra paper request for every result. Score ordering is currently based on term frequency in the engine. |
| Suggestions | `GET /suggest?prefix=` matches a static word list. The UI sends single-token prefixes. | Use the indexed vocabulary, normalize prefixes the same way as search, and return a bounded `{ suggestions: string[] }` list. Support empty results. |
| Paper and citation | `GET /paper/{paper_id}` looks up numeric fixtures. The reader constructs links from arXiv IDs where available. | Read indexed metadata by stable ID and return 404 for unknown IDs. Include title, abstract, authors, categories, date, and available arXiv ID, DOI, license, access, type, venue, and PDF/original URLs. Return ordered `sections: { title, body }[]` when full text is available. Decide how external IDs are exposed alongside the numeric route. |
| Subject browsing, filters, and sorting | The browser demo handles blank-query browsing, subject selection, filters, and non-relevance sorting. | Agree on query parameters for subject, author, venue, access, type, publication year and bounds, and sort. Apply conditions before counting and pagination and add a deterministic tie-breaker to every sort. The filter editor needs a match count for draft filters before the user applies them. Return the same total as the full search for those conditions. Allow subject-only requests without requiring a textual query. Use a subject taxonomy with stable display labels and codes. |
| Meaning search | The API accepts `mode=semantic` and returns the keyword fixtures. The browser demo uses related terms. | Connect a semantic retrieval index and define score, sorting, and filter behavior for semantic results. Report service unavailability explicitly so it can be reflected in the UI. |

## 2. Connect staff actions and data

Proposed route names are open for review. Existing staff behavior is local to the current browser tab.

| UI capability | Backend contract needed |
| --- | --- |
| Staff access | Authenticate staff and enforce authorization for every page operation. Use Django admin for account management. |
| Pages | List, search, create, edit, and delete pages with stable IDs, titles, text, and draft or published status. Update the search index on publication, edits, unpublishing, and deletion. |
| Page details | Return last edit timestamps and aggregate public view counts. Record published reader opens separately from editor visits. |
| Bulk import | Validate the batch and report errors by file and record. Reject duplicate titles and invalid fields before writing. Keep retries safe and report indexing failures. |

## 3. Agree on integration behavior

- Standardize error responses for invalid filters, unavailable services, expired staff sessions, unknown records, and write conflicts. Keep UI loading, zero results, errors, and demo fixtures distinguishable.
- Document deployment routing, index path and lifecycle, request limits, and same-origin session handling. Support CORS only where the deployment uses a separate API origin.
- Bookmarks currently live in browser storage. A saved-papers API is optional if users need account-based or cross-device saves. Citation formatting and clipboard actions work in the browser with paper metadata.
