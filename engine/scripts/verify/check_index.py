"""Checks that the inverted index matches the forward index.

Usage:  python engine/scripts/verify/check_index.py --index-dir data/indexes/full
"""
import argparse
import sys
import time

from engine.verify import check_index


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--index-dir", required=True)
    ap.add_argument("--seed", type=int, default=1)
    args = ap.parse_args()
    t0 = time.time()
    errors = check_index(args.index_dir, seed=args.seed)
    if errors:
        print(f"FAIL: {len(errors)} problems (first 10):")
        for e in errors[:10]:
            print("  -", e)
        sys.exit(1)
    print(f"PASS: forward and inverted index agree ({time.time() - t0:.1f}s)")


if __name__ == "__main__":
    main()
