"""Measures query time and RAM.

Usage:  python engine/scripts/benchmark.py --index-dir data/indexes/full
        python engine/scripts/benchmark.py --index-dir data/indexes/full --store plain      (no barrels, for comparison)
Project limits: 1-word query < 500 ms, 5-word query < 1.5 s, RAM <= 2 GB.
"""
import argparse
import os
import random
import statistics
import time

from engine.indexing.forward_index import load_offsets
from engine.indexing.metadata import read_metadata
from engine.retrieval.search import SearchEngine
from engine.tokenizer import tokenize_doc

LIMIT_MS = {1: 500, 5: 1500}


def rss_mb():
    with open("/proc/self/status") as f:
        for line in f:
            if line.startswith("VmRSS"):
                return int(line.split()[1]) / 1024
    return float("nan")


def pct(values, p):
    values = sorted(values)
    return values[min(len(values) - 1, int(len(values) * p))]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--index-dir", required=True)
    ap.add_argument("--store", default="auto", choices=["auto", "barrels", "plain"])
    ap.add_argument("--queries", type=int, default=100, help="queries per length")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--cache-mb", type=int, default=256, help="barrel cache size (barrels only)")
    args = ap.parse_args()
    rnd = random.Random(args.seed)
    d = args.index_dir

    store = None
    if args.store in ("auto", "barrels") and os.path.isdir(os.path.join(d, "barrels")):
        from engine.indexing.barrels import BarrelStore
        store = BarrelStore(d, max_cache_bytes=args.cache_mb * 1024 * 1024)
    engine = SearchEngine(d, store=store, store_kind=args.store)
    print(f"store: {type(engine.store).__name__}   RAM after start: {rss_mb():.0f} MB")
    offs = load_offsets(os.path.join(d, "metadata.offsets"))
    meta = open(os.path.join(d, "metadata.jsonl"), "rb")
    n_docs = len(offs) - 1
    inv_lex = {v: k for k, v in engine.lexicon.items()}

    def words_of_random_doc():
        r = read_metadata(meta, offs, rnd.randrange(n_docs))
        tokens, _ = tokenize_doc(r["title"], r["abstract"])
        return sorted(set(tokens))

    sets = {"typical (words from a real document)": lambda L: rnd.sample(words_of_random_doc(), L) if True else None,
            "worst case (the most common words)": lambda L: [inv_lex[i] for i in rnd.sample(range(30), L)]}
    ok = True
    total_queries = 0
    for name, make in sets.items():
        print(f"\n{name}")
        print(f"{'words':>5} {'median ms':>10} {'p95 ms':>9} {'max ms':>9} {'avg hits':>9}  limit")
        for L in range(1, 6):
            times, hits = [], []
            for _ in range(args.queries):
                try:
                    q = " ".join(make(L))
                except ValueError:
                    continue
                r = engine.search(q)
                total_queries += 1
                times.append(r["time_ms"])
                hits.append(r["total"])
            lim = LIMIT_MS.get(L)
            status = ""
            if lim:
                status = f"{lim} ms  {'OK' if max(times) < lim else 'SLOW'}"
                ok &= max(times) < lim
            print(f"{L:>5} {statistics.median(times):>10.1f} {pct(times, .95):>9.1f} {max(times):>9.1f} "
                  f"{statistics.mean(hits):>9.0f}  {status}")
    stats = engine.store.stats()
    print("\nstore stats:", stats)
    if "barrel_loads" in stats:
        print(f"barrels read from disk per query: {stats['barrel_loads'] / total_queries:.2f} "
              f"(cache {args.cache_mb} MB)")
    print(f"peak RAM: {rss_mb():.0f} MB   (limit 2048 MB)")
    print("RESULT:", "within the project limits" if ok and rss_mb() < 2048 else "OVER A LIMIT")


if __name__ == "__main__":
    main()
