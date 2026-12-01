"""BERT'S WORDPIECE TOKENISER IN PLAIN PYTHON, for the sentence model the watch check reads captions with (app/watch.py).

It does exactly what the `tokenizers` package does for an uncased BERT vocabulary (all-MiniLM-L6-v2's tokenizer.json): clean the
text, lower-case it and strip accents, put spaces round CJK characters and punctuation, split on whitespace, then cut each word
into the longest pieces the vocabulary has (later pieces start with "##"); a word with no way to cut it, or over 100 characters,
is [UNK]. Wrapped in [CLS] ... [SEP] and cut to `max_len`. Written here so the worker needs no tokeniser package; the tests hold it
to the package's own output.
"""
from __future__ import annotations

import json
import unicodedata
from pathlib import Path


def _is_punct(ch: str) -> bool:
    cp = ord(ch)
    if (33 <= cp <= 47) or (58 <= cp <= 64) or (91 <= cp <= 96) or (123 <= cp <= 126):
        return True
    return unicodedata.category(ch).startswith("P")


def _is_cjk(cp: int) -> bool:
    return (0x4E00 <= cp <= 0x9FFF or 0x3400 <= cp <= 0x4DBF or 0x20000 <= cp <= 0x2A6DF or 0x2A700 <= cp <= 0x2B73F
            or 0x2B740 <= cp <= 0x2B81F or 0x2B820 <= cp <= 0x2CEAF or 0xF900 <= cp <= 0xFAFF or 0x2F800 <= cp <= 0x2FA1F)


def _is_control(ch: str) -> bool:
    if ch in "\t\n\r":
        return False
    return unicodedata.category(ch) in ("Cc", "Cf")


def _is_space(ch: str) -> bool:
    return ch in " \t\n\r" or unicodedata.category(ch) == "Zs"


class WordPiece:
    def __init__(self, tokenizer_json: Path, max_len: int = 128):
        spec = json.loads(Path(tokenizer_json).read_text(encoding="utf-8"))
        self.vocab: dict[str, int] = spec["model"]["vocab"]
        self.unk = self.vocab[spec["model"].get("unk_token", "[UNK]")]
        self.prefix = spec["model"].get("continuing_subword_prefix", "##")
        self.max_chars = int(spec["model"].get("max_input_chars_per_word", 100))
        self.cls, self.sep = self.vocab["[CLS]"], self.vocab["[SEP]"]
        self.max_len = max_len

    def _normal(self, text: str) -> str:
        out = []
        for ch in text:
            cp = ord(ch)
            if cp == 0 or cp == 0xFFFD or _is_control(ch):
                continue
            if _is_space(ch):
                out.append(" ")
            elif _is_cjk(cp):
                out.append(f" {ch} ")
            else:
                out.append(ch)
        t = unicodedata.normalize("NFD", "".join(out).lower())
        return "".join(c for c in t if unicodedata.category(c) != "Mn")

    def _words(self, text: str) -> list[str]:
        words: list[str] = []
        for chunk in text.split():
            cur = ""
            for ch in chunk:
                if _is_punct(ch):
                    if cur:
                        words.append(cur)
                        cur = ""
                    words.append(ch)
                else:
                    cur += ch
            if cur:
                words.append(cur)
        return words

    def _pieces(self, word: str) -> list[int]:
        if len(word) > self.max_chars:
            return [self.unk]
        ids: list[int] = []
        start = 0
        while start < len(word):
            end, hit = len(word), None
            while start < end:
                sub = word[start:end] if start == 0 else self.prefix + word[start:end]
                if sub in self.vocab:
                    hit = self.vocab[sub]
                    break
                end -= 1
            if hit is None:
                return [self.unk]
            ids.append(hit)
            start = end
        return ids

    def encode(self, text: str) -> list[int]:
        ids = [i for w in self._words(self._normal(text)) for i in self._pieces(w)]
        return [self.cls, *ids[: self.max_len - 2], self.sep]
