"""Checks that every word's postings read through the barrels equal the original inverted.bin.

Usage:  python engine/scripts/verify/check_barrels.py --index-dir data/indexes/full
        python engine/scripts/verify/check_barrels.py --index-dir data/indexes/full --sample 2000   (quicker)
"""
import argparse
import os
import random
import sys
import time

from engine.indexing.barrels import BarrelStore
from engine.verify import PostingsReader


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--index-dir", required=True)
    ap.add_argument("--sample", type=int, default=0, help="check only N random words (0 = all words)")
    args = ap.parse_args()
    t0 = time.time()
    ref = PostingsReader(os.path.join(args.index_dir, "inverted"))
    store = BarrelStore(args.index_dir)
    words = list(range(ref.num_words))
    if args.sample:
        words = random.Random(1).sample(words, min(args.sample, len(words)))
    errors = []
    for w in words:
        if store.n_docs(w) != ref.n_docs(w):
            errors.append(f"word {w}: n_docs {store.n_docs(w)} != {ref.n_docs(w)}")
        if store.get_postings(w) != ref.get(w):
            errors.append(f"word {w}: postings differ")
        if len(errors) >= 10:
            break
    try:
        store.get_postings(ref.num_words)
        errors.append("unknown word_id did not raise IndexError")
    except IndexError:
        pass
    if errors:
        print(f"FAIL ({len(errors)} problems):")
        for e in errors:
            print("  -", e)
        sys.exit(1)
    print(f"PASS: {len(words):,} words identical through barrels ({time.time() - t0:.1f}s)")
    print("store stats:", store.stats())


if __name__ == "__main__":
    main()
