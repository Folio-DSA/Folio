"""
CLI to build disk-backed average GloVe document vectors (doc_vectors.bin + doc_vectors.offsets).

Usage:
  python engine/scripts/build/build_vectors.py --index-dir data/indexes/full --glove data/datasets/raw/glove.6B.100d.txt
  python engine/scripts/build/build_vectors.py --index-dir data/indexes/mini --glove data/datasets/raw/glove.6B.100d.txt
"""

import argparse
from pathlib import Path


from engine.semantic.vectors import build_doc_vectors


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build binary document vectors and offsets from forward.bin and GloVe."
    )
    parser.add_argument(
        "--index-dir",
        required=True,
        help="Directory containing lexicon.json, forward.bin, forward.offsets (e.g. data/indexes/full)",
    )
    parser.add_argument(
        "--glove",
        required=True,
        help="Path to pre-trained GloVe text file (e.g. data/datasets/raw/glove.6B.100d.txt)",
    )
    parser.add_argument(
        "--title-weight",
        type=float,
        default=1.0,
        help="Weight multiplier for title tokens relative to abstract tokens (default: 1.0)",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    stats = build_doc_vectors(
        args.index_dir,
        args.glove,
        title_weight=args.title_weight,
    )

    mib = 1024 * 1024
    print(f"Document vectors written to: {args.index_dir}")
    print(f"  Docs vectorized : {stats.num_docs:,} (zero vectors: {stats.zero_vector_docs:,})")
    print(f"  Vector dim      : {stats.dim}")
    print(f"  Lexicon matched : {stats.vocab_matched:,} / {stats.vocab_total:,}")
    print(f"  Binary size     : {stats.bin_size_bytes / mib:.2f} MiB ({stats.bin_size_bytes:,} bytes)")
    print(f"  Offsets size    : {stats.offsets_size_bytes / 1024:.1f} KiB")
    print(f"  Elapsed time    : {stats.elapsed_seconds:.2f} s")


if __name__ == "__main__":
    main()