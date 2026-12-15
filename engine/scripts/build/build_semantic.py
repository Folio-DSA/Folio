"""Build or refresh the meaning-search files for an index.

Usage:
    python -m engine.scripts.build.build_semantic --index-dir data/indexes/full

The GloVe source file is downloaded on first use when it is missing. Existing
vectors are kept when they are already newer than their inputs.
"""
import argparse
import os
import time

from engine.lexicon import load_lexicon
from engine.retrieval.search import SearchEngine
from engine.semantic.glove import GloveVectors, build_glove_subset
from engine.semantic.semantic import build_docvecs
from engine.scripts.build.fetch_glove import DEFAULT_MEMBER, DEFAULT_URL, ensure_glove


def missing_or_older(paths, newer_than, optional=()):
    if not os.path.isfile(newer_than):
        return True
    target = os.path.getmtime(newer_than)
    for path in paths:
        if not os.path.isfile(path):
            return True
        if os.path.getmtime(path) > target:
            return True
    return any(os.path.isfile(path) and os.path.getmtime(path) > target for path in optional)


def build_semantic(index_dir, glove_path, glove_url=DEFAULT_URL, member=DEFAULT_MEMBER, force=False):
    index_dir = os.path.abspath(index_dir)
    lexicon_path = os.path.join(index_dir, "lexicon.json")
    glove_vec = os.path.join(index_dir, "glove.vec")
    glove_json = os.path.join(index_dir, "glove.json")
    docvecs = os.path.join(index_dir, "docvecs.json")

    rebuild_glove = force or missing_or_older(
        [lexicon_path], glove_json, optional=[glove_path]
    ) or not os.path.isfile(glove_vec)
    if rebuild_glove:
        started = time.perf_counter()
        ensure_glove(glove_path, glove_url, member)
        count, dim = build_glove_subset(glove_path, load_lexicon(lexicon_path), index_dir)
        print(
            f"Wrote {count:,} GloVe word vectors (dim {dim}) "
            f"in {time.perf_counter() - started:.1f} s"
        )

    inputs = [
        glove_json,
        glove_vec,
        lexicon_path,
        os.path.join(index_dir, "inverted.bin"),
        os.path.join(index_dir, "inverted.offsets"),
        os.path.join(index_dir, "forward.bin"),
        os.path.join(index_dir, "forward.offsets"),
    ]
    rebuild_docvecs = (
        force
        or not os.path.isfile(os.path.join(index_dir, "docvecs.f32"))
        or missing_or_older(inputs, docvecs)
    )
    if rebuild_docvecs:
        started = time.perf_counter()
        engine = SearchEngine(index_dir, store_kind="plain")
        try:
            glove = GloveVectors(index_dir)
            n = build_docvecs(
                index_dir,
                engine,
                glove,
                progress=lambda i, n: print(f"  {i}/{n}", flush=True),
            )
        finally:
            engine.close()
        print(f"Wrote {n:,} paper vectors (dim {glove.dim}) in {time.perf_counter() - started:.1f} s")

    if not rebuild_glove and not rebuild_docvecs:
        print(f"Meaning search vectors are already up to date in {index_dir}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--index-dir", default="data/indexes/full")
    parser.add_argument("--glove", default="data/datasets/raw/glove.6B.100d.txt")
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--member", default=DEFAULT_MEMBER)
    parser.add_argument("--force", action="store_true", help="Rebuild even when files are current")
    args = parser.parse_args()
    build_semantic(args.index_dir, args.glove, args.url, args.member, args.force)


if __name__ == "__main__":
    main()
