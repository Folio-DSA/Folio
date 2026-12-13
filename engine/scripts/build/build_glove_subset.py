"""Step 1 of semantic search. Usage:
    python engine/scripts/build/build_glove_subset.py --glove glove.6B.100d.txt --index-dir data/indexes/full
Writes glove.vec + glove.json into the index folder."""
import argparse
import os

from engine.semantic.glove import build_glove_subset
from engine.lexicon import load_lexicon

ap = argparse.ArgumentParser()
ap.add_argument("--glove", required=True, help="GloVe .txt file, e.g. glove.6B.100d.txt")
ap.add_argument("--index-dir", default="data/indexes/full")
a = ap.parse_args()
lex = load_lexicon(os.path.join(a.index_dir, "lexicon.json"))
n, dim = build_glove_subset(a.glove, lex, a.index_dir)
print(f"kept {n} word vectors of dimension {dim} in {a.index_dir}")
