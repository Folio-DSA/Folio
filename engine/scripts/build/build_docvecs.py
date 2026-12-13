"""Step 2 of semantic search (needs glove.vec from step 1). Usage:
    python engine/scripts/build/build_docvecs.py --index-dir data/indexes/full
Writes docvecs.f32 + docvecs.json (one normalised vector per paper)."""
import argparse
import time

from engine.semantic.glove import GloveVectors
from engine.retrieval.search import SearchEngine
from engine.semantic.semantic import build_docvecs

ap = argparse.ArgumentParser()
ap.add_argument("--index-dir", default="data/indexes/full")
a = ap.parse_args()
t = time.time()
engine = SearchEngine(a.index_dir, store_kind="plain")
glove = GloveVectors(a.index_dir)
n = build_docvecs(a.index_dir, engine, glove, progress=lambda i, n: print(f"  {i}/{n}"))
print(f"wrote {n} paper vectors (dim {glove.dim}) in {time.time() - t:.1f} s")
