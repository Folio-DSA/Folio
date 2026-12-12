"""Step 1 of semantic search. Usage:
    python scripts/build_glove_subset.py --glove glove.6B.100d.txt --index-dir index/full
Writes glove.vec + glove.json into the index folder."""
import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from engine.glove import build_glove_subset                        # noqa: E402
from engine.lexicon import load_lexicon                            # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--glove", required=True, help="GloVe .txt file, e.g. glove.6B.100d.txt")
ap.add_argument("--index-dir", default="index/full")
a = ap.parse_args()
lex = load_lexicon(os.path.join(a.index_dir, "lexicon.json"))
n, dim = build_glove_subset(a.glove, lex, a.index_dir)
print(f"kept {n} word vectors of dimension {dim} in {a.index_dir}")
