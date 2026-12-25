"""THE RULE FOR A PROMPT HERE, the same as the server's (../../CLAUDE.md): who it is, its principles, the form of its answer.

A principle is one imperative line of at most 120 characters: no example, no list of cases, no reason why. tests/test_principles.py holds
every tuple named *_PRINCIPLES to it, and every other text of server/. Plutto's own code is not ours to change here: app/ is copied from it
whole by sync_plutto.py, and server/reply.py is kept alike with its chat.
"""
from typing import Sequence

LINE_MAX = 120


def lines(principles: Sequence[str]) -> str:
    """The principles as a prompt carries them, one a line."""
    return "\n".join(f"- {p}" for p in principles)
