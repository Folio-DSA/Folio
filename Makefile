PYTHON ?= python3
VENV ?= .venv
PY = $(VENV)/bin/python
MANAGE = $(PY) backend/manage.py
INDEX_DIR ?= data/indexes/full
DATASET ?= data/datasets/subset/arxiv_60k.jsonl
GLOVE ?= data/datasets/raw/glove.6B.100d.txt
BACKEND_PORT ?= 8000
FRONTEND_PORT ?= 5173

.PHONY: setup dev backend frontend migrate index semantic verify test lint build

setup:
	@test -x $(PY) || $(PYTHON) -m venv $(VENV)
	@if $(PY) -m pip --version >/dev/null 2>&1; then \
		$(PY) -m pip install -e ./engine -r backend/requirements.txt; \
	else \
		uv pip install --python $(PY) -e ./engine -r backend/requirements.txt; \
	fi
	npm --prefix frontend ci

dev:
	ARXIV_API_PROXY=http://127.0.0.1:$(BACKEND_PORT) $(MAKE) -j2 backend frontend

backend:
	PYTHONPATH=. $(MANAGE) runserver 127.0.0.1:$(BACKEND_PORT)

frontend:
	npm --prefix frontend run dev -- --port $(FRONTEND_PORT)

migrate:
	$(MANAGE) migrate

# Never rebuild a populated index on startup. It can contain staff additions.
index: $(INDEX_DIR)/barrels/barrels_meta.json

$(INDEX_DIR)/inverted.bin:
	$(PY) -m engine.scripts.build.build_all --input $(DATASET) --out $(INDEX_DIR)

$(INDEX_DIR)/barrels/barrels_meta.json: $(INDEX_DIR)/inverted.bin
	$(PY) -m engine.scripts.build.build_barrels --index-dir $(INDEX_DIR)

# Optional meaning search. Restart Django after building or replacing vectors.
semantic: $(INDEX_DIR)/inverted.bin
	@test -f "$(GLOVE)" || { echo "Missing $(GLOVE). Download glove.6B.100d.txt into data/datasets/raw/ or pass GLOVE=/path/to/glove.6B.100d.txt."; exit 1; }
	$(PY) -m engine.scripts.build.build_glove_subset --glove "$(GLOVE)" --index-dir "$(INDEX_DIR)"
	$(PY) -m engine.scripts.build.build_docvecs --index-dir "$(INDEX_DIR)"

verify:
	$(PY) -m engine.scripts.verify.check_index --index-dir $(INDEX_DIR)
	$(PY) -m engine.scripts.verify.check_barrels --index-dir $(INDEX_DIR)

test:
	$(PY) -m pytest -q engine
	$(PY) -m pytest -q backend

lint:
	npm --prefix frontend run lint

build:
	npm --prefix frontend run build
