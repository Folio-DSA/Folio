"""
CLI to split an inverted index into size-balanced barrels.

Usage:
  python3 engine/scripts/build/build_barrels.py --index-dir data/indexes/full
  python3 engine/scripts/build/build_barrels.py --index-dir data/indexes/full --target-bytes 8388608
"""

import argparse
from pathlib import Path


from engine.indexing.barrels import build_barrels


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Split inverted.bin into size-balanced barrels."
    )
    parser.add_argument(
        "--index-dir",
        required=True,
        help="Directory containing inverted.bin and inverted.offsets (e.g. data/indexes/full)",
    )
    parser.add_argument(
        "--target-bytes",
        type=int,
        default=8 * 1024 * 1024,
        help="Target maximum size per barrel in bytes (default: 8 MiB = 8388608)",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    stats = build_barrels(args.index_dir, target_bytes=args.target_bytes)

    mib = 1024 * 1024
    print(f"Barrels written to: {Path(args.index_dir) / 'barrels'}")
    print(f"  Words indexed : {stats.num_words:,}")
    print(f"  Barrels built : {stats.num_barrels:,}")
    print(f"  Total size    : {stats.total_bytes / mib:.2f} MiB ({stats.total_bytes:,} bytes)")
    print(f"  Barrel sizes  : min {stats.min_barrel_bytes / mib:.2f} MiB | max {stats.max_barrel_bytes / mib:.2f} MiB")
    print(f"  Elapsed time  : {stats.elapsed_seconds:.2f} s")


if __name__ == "__main__":
    main()