# Search engine

The standalone Python package provides indexing, keyword retrieval, ranking, autocomplete and optional semantic retrieval. Django imports it directly. For engine-only work, install it in an active virtual environment from the repository root.

```sh
python -m pip install -e './engine[test]'
python -m pytest engine
```

## Build and verify

Run these commands from the repository root after `make setup`. To use an engine-only environment, override `VENV` with its directory.

```sh
make index
make verify
```

The full build uses the committed 60,000-paper subset. The build target skips existing index files. For a quick independent build, choose another directory.

```sh
make index DATASET=data/datasets/sample/arxiv_sample_1k.jsonl INDEX_DIR=data/indexes/sample
make verify INDEX_DIR=data/indexes/sample
```

To generate new samples, download the [arXiv metadata snapshot](https://www.kaggle.com/datasets/Cornell-University/arxiv) into `data/datasets/raw/`. Use a separate output directory to preserve the canonical subsets.

```sh
.venv/bin/python -m engine.scripts.build.make_subset --input data/datasets/raw/arxiv-metadata-oai-snapshot.json --out-dir data/datasets/raw/generated --n 60000 --sample-n 1000
```

## Individual steps

The following commands assume an activated virtual environment and an unused output directory. Keep existing indexes with their corresponding workspaces and back them up before maintenance.

```sh
out=data/indexes/experiment
python -m engine.scripts.build.build_forward --input data/datasets/subset/arxiv_60k.jsonl --out "$out"
python -m engine.scripts.build.build_inverted --index-dir "$out"
python -m engine.scripts.build.build_barrels --index-dir "$out"
make verify INDEX_DIR="$out"
```

## Semantic search

Meaning search uses `docvecs.f32`, `docvecs.json`, `glove.vec` and `glove.json` in the active index. `make index` builds them automatically after the keyword index. If `data/datasets/raw/glove.6B.100d.txt` is missing, the build downloads the official GloVe archive once, extracts the 100-dimensional file and removes the archive. Restart Django to load new vectors.

```sh
make semantic
```

The target refreshes missing or stale vectors and skips files that are already current. To use another index, GloVe path or mirror, override the variables:

```sh
make semantic INDEX_DIR=data/indexes/mini GLOVE=path/to/glove.6B.100d.txt
make semantic GLOVE_URL=https://example.com/glove.6B.zip
```

Individual steps are available when needed:

```sh
python -m engine.scripts.build.fetch_glove --output data/datasets/raw/glove.6B.100d.txt
python -m engine.scripts.build.build_glove_subset --glove data/datasets/raw/glove.6B.100d.txt --index-dir data/indexes/full
python -m engine.scripts.build.build_docvecs --index-dir data/indexes/full
```

`glove.vec` and `glove.json` hold the GloVe subset. `docvecs.f32` and `docvecs.json` hold one normalised vector per base-index paper. Without all four files, keyword search still works and the API reports meaning search as unavailable.

## Maintenance

Run the benchmark to measure query latency. Stop the server before merging added papers into the main index.

```sh
python -m engine.scripts.benchmark --index-dir data/indexes/full
python -m engine.scripts.build.merge_delta --index-dir data/indexes/full
```

## Output files explained

After running `build_all.py --out data/indexes/full` you will find:

| File | Size (approx.) | Description |
|---|---|---|
| `lexicon.json` | ~2 MB | JSON object mapping every unique token → integer word ID. IDs are assigned in descending frequency order (most common word = 0), which keeps high-frequency terms in the lowest-numbered inverted-index barrel. |
| `forward.bin` | ~50 MB | Binary forward index. **Per-document layout (little-endian):** `doc_id u32 \| title_len u16 \| total_len u16 \| n_terms u32`, then for each unique word (sorted by `word_id`): `word_id u32 \| title_freq u16 \| abstract_freq u16 \| n_pos u16 \| n_pos × position u16`. Positions count tokens from the start of the title. `position < title_len` means the word is in the title. |
| `forward.offsets` | ~0.5 MB | `(num_docs + 1)` × `u64` byte offsets. `offsets[i]` and `offsets[i+1]` are the start and end byte of document `i` in `forward.bin`, enabling O(1) random access. |
| `inverted.bin` | ~80 MB | Binary inverted index. **Per-word layout:** `n_docs u32`, then `n_docs` postings, each: `doc_id u32 \| freq u16 \| n_pos u16 \| n_pos × position u16`. Postings are sorted by `doc_id` (ascending). |
| `inverted.offsets` | ~1.2 MB | One entry per word ID: `byte_offset u64 \| byte_length u32` (12 bytes each). Seek to `word_id × 12` to find any word's postings in O(1). |
| `metadata.jsonl` | ~30 MB | Newline-delimited JSON, one record per document in `doc_id` order. Each record contains `id`, `title`, `authors`, `categories`, `update_date`, `journal_ref`, `versions`, `abstract`. |
| `metadata.offsets` | ~0.5 MB | `(num_docs + 1)` × `u64` byte offsets into `metadata.jsonl`, enabling O(1) retrieval of any document's metadata without loading the whole file. |
| `docmap.json` | ~0.5 MB | JSON array: `docmap[doc_id]` = arXiv paper ID string (e.g. `"1706.03762"`). Used to translate internal integer `doc_id` back to the canonical arXiv identifier. |

Semantic search in the app uses `engine/semantic/semantic.py` (build with `build_glove_subset.py` and `build_docvecs.py`). `engine/semantic/vectors.py` and `build_vectors.py` are Salman's own implementation of document vectors, with the same idea.
