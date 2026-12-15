# Folio

Folio searches arXiv paper metadata and abstracts for CS-250 Data Structures & Algorithms. The standalone Python engine reads binary indexes. Django provides the API and manages staff accounts and sessions in SQLite. Paper edits, imports and activity stay in files.

## Quick start

Use a POSIX environment with Python 3.10+, Node.js 22.12+, npm and Make. Run commands from the repository root. If upgrading an existing installation, [move local data first](docs/backend.md#moving-an-existing-installation).

```sh
make setup
make index
make migrate
make dev
```

Open [Folio](http://localhost:5173). Vite proxies `/api` to Django on port 8000. The index build uses the committed 60,000-paper dataset and downloads GloVe once to build meaning-search vectors. For a quick preview, skip `make index` to use the bundled 100-paper mini index. Staff data is separate for each index.

To administer staff, run `.venv/bin/python backend/manage.py createsuperuser` and open [Django admin](http://127.0.0.1:8000/admin/). Create users, assign the **Staff** group and hand out credentials directly. Ordinary editors can use [the workspace](http://localhost:5173/staff) without Django admin access.

## Project layout

| Directory | Contents |
|---|---|
| [backend/](docs/backend.md) | Django apps, configuration, API tests and staff administration |
| [engine/](docs/engine.md) | Installable search package, build scripts, verification, benchmarks and tests |
| [frontend/](docs/frontend.md) | React and Vite application for visitors and staff |
| data/ | Datasets, indexes and private runtime storage |
| docs/ | Technical guides and the Chort design file |

## Development

| Command | Purpose |
|---|---|
| `make setup` | Create the virtual environment, install the editable engine, Python dependencies and frontend packages |
| `make dev` | Run both servers until interrupted |
| `make backend`, `make frontend` | Run either server independently |
| `make migrate` | Apply Django migrations |
| `make index` | Build the full index, barrels and meaning-search vectors if missing |
| `make verify` | Check the forward index, inverted index and barrels |
| `make test` | Run the engine and Django test suites |
| `make lint`, `make build` | Lint or build the frontend |

To verify the bundled mini index, run `make verify INDEX_DIR=data/indexes/mini`. Environment overrides are optional. See [backend/.env.example](backend/.env.example) for Django settings and [frontend/.env.example](frontend/.env.example) for local Vite overrides. Both Amplify and EC2 deploy from `main`. See the [deployment guide](docs/deployment.md) for AWS setup and updates.
