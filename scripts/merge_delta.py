"""
CLI to fold the dynamic delta index into the main inverted index and rebuild barrels.

Usage:
  python scripts/merge_delta.py --index-dir index/full
  python scripts/merge_delta.py --index-dir index/mini --target-bytes 32768
"""

import argparse
from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from engine.delta import merge_delta


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Merge delta index into main inverted index and rebuild barrels."
    )
    parser.add_argument(
        "--index-dir",
        required=True,
        help="Path to index directory (e.g. index/full or index/mini)",
    )
    parser.add_argument(
        "--target-bytes",
        type=int,
        default=8 * 1024 * 1024,
        help="Target barrel size in bytes when rebuilding barrels (default: 8 MiB)",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    stats = merge_delta(args.index_dir, target_bytes=args.target_bytes)
    print(f"Delta merge complete for: {args.index_dir}")
    print(f"  Docs merged   : {stats.merged_docs:,}")
    print(f"  Total words   : {stats.total_words:,}")
    print(f"  Barrels built : {stats.num_barrels:,}")
    print(f"  Elapsed time  : {stats.elapsed_seconds:.2f} s")


if __name__ == "__main__":
    main()