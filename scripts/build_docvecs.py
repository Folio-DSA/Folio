"""Step 2 of semantic search (needs glove.vec from step 1). Usage:
    python scripts/build_docvecs.py --index-dir index/full
Writes docvecs.f32 + docvecs.json (one normalised vector per paper)."""
import argparse
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from engine.glove import GloveVectors                              # noqa: E402
from engine.search import SearchEngine                             # noqa: E402
from engine.semantic import build_docvecs                          # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--index-dir", default="index/full")
a = ap.parse_args()
t = time.time()
engine = SearchEngine(a.index_dir, store_kind="plain")
glove = GloveVectors(a.index_dir)
n = build_docvecs(a.index_dir, engine, glove, progress=lambda i, n: print(f"  {i}/{n}"))
print(f"wrote {n} paper vectors (dim {glove.dim}) in {time.time() - t:.1f} s")
