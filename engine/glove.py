"""GloVe word vectors, reduced to the words this project needs.

The full GloVe text file is large (hundreds of MB). build_glove_subset() reads it
once and keeps only (a) every word of our lexicon and (b) the first EXTRA_TOP
words of the file (GloVe is sorted by frequency, so these are common English
words, useful for query words that never occur in the papers).

Files written to the index folder (this is the format other code relies on):
    glove.vec    float32, row-major, shape (V, dim), little endian
    glove.json   {"dim": dim, "words": {word: row}}
"""
import json
import os

import numpy as np

EXTRA_TOP = 50000


def build_glove_subset(glove_txt, lexicon, out_dir, extra_top=EXTRA_TOP):
    """Returns (number of words kept, dim)."""
    rows, words, dim = [], {}, None
    with open(glove_txt, "r", encoding="utf8") as f:
        for n, line in enumerate(f):
            word, _, rest = line.rstrip("\n").partition(" ")
            if word not in lexicon and n >= extra_top:
                continue
            if word in words:
                continue
            vec = np.asarray(rest.split(" "), dtype=np.float32)
            if dim is None:
                dim = len(vec)
            if len(vec) != dim:
                continue                                   # damaged line
            words[word] = len(rows)
            rows.append(vec)
    if not rows:
        raise ValueError("no vectors read from " + glove_txt)
    np.asarray(rows, dtype=np.float32).tofile(os.path.join(out_dir, "glove.vec"))
    with open(os.path.join(out_dir, "glove.json"), "w", encoding="utf8") as f:
        json.dump({"dim": dim, "words": words}, f)
    return len(rows), dim


class GloveVectors:
    def __init__(self, index_dir):
        with open(os.path.join(index_dir, "glove.json"), encoding="utf8") as f:
            meta = json.load(f)
        self.dim = meta["dim"]
        self.words = meta["words"]
        self.matrix = np.memmap(os.path.join(index_dir, "glove.vec"), dtype=np.float32,
                                mode="r").reshape(-1, self.dim)

    def get(self, word):
        row = self.words.get(word)
        return None if row is None else self.matrix[row]
