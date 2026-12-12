"""Trie autocomplete built from the lexicon.

Word IDs in the lexicon are sorted by frequency (ID 0 = most frequent), so words
are inserted in ID order and every node keeps the first K words that pass
through it. Those are the K most frequent words with that prefix, so a lookup is
just "walk down the prefix" and costs O(length of prefix), no matter how many
words share the prefix.

Only plain words are suggested: letters only, at least 2 letters, no stopwords.
"""
from engine.tokenizer import STOPWORDS, normalize

K = 8


class _Node:
    __slots__ = ("children", "top")

    def __init__(self):
        self.children = {}
        self.top = []          # word IDs, most frequent first (at most K)


class Trie:
    def __init__(self, lexicon, k=K):
        """lexicon: dict word -> word_id (lower ID = more frequent)."""
        self.k = k
        self.root = _Node()
        self.words = {}        # word_id -> word, only for suggested words
        for word, wid in sorted(lexicon.items(), key=lambda kv: kv[1]):
            self.add(word, wid)

    def add(self, word, wid):
        """Insert one word. Call in increasing word-ID order (new words get the
        highest IDs, so they are the least frequent and go to the end of a node's list)."""
        if len(word) < 2 or not word.isascii() or not word.isalpha() or word in STOPWORDS:
            return
        if wid in self.words:
            return
        self.words[wid] = word
        node = self.root
        for ch in word:
            nxt = node.children.get(ch)
            if nxt is None:
                nxt = node.children[ch] = _Node()
            node = nxt
            if len(node.top) < self.k:
                node.top.append(wid)

    def complete_word(self, prefix, limit=None):
        """Most frequent words that start with prefix."""
        prefix = normalize(prefix)
        node = self.root
        for ch in prefix:
            node = node.children.get(ch)
            if node is None:
                return []
        ids = node.top if limit is None else node.top[:limit]
        return [self.words[i] for i in ids]

    def suggest(self, text, limit=None):
        """Completions for the text in the search box.

        Only the last word is completed and the earlier words are kept, so
        'data stru' -> ['data structures', 'data structure', ...]. Text that ends
        with a space (or is empty) has nothing to complete -> [].
        """
        if not text or text[-1].isspace():
            return []
        head, _, last = text.rpartition(" ")
        head = head.strip()
        out = []
        for w in self.complete_word(last, limit):
            out.append((head + " " + w) if head else w)
        return out
