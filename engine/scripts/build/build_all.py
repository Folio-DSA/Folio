"""One command that builds everything: lexicon, forward index, metadata, inverted index.

Usage:  python engine/scripts/build/build_all.py --input data/datasets/sample/arxiv_sample_1k.jsonl --out data/indexes/sample
        python engine/scripts/build/build_all.py --input data/datasets/subset/arxiv_60k.jsonl --out data/indexes/full
"""
import argparse
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def run(*cmd):
    print("\n$", " ".join(cmd))
    subprocess.run([sys.executable, *cmd], check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--limit", type=int, default=None)
    args = ap.parse_args()
    fwd = [os.path.join(HERE, "build_forward.py"), "--input", args.input, "--out", args.out]
    if args.limit:
        fwd += ["--limit", str(args.limit)]
    run(*fwd)
    run(os.path.join(HERE, "build_inverted.py"), "--index-dir", args.out)
    run(os.path.join(HERE, "..", "verify", "check_index.py"), "--index-dir", args.out)


if __name__ == "__main__":
    main()
