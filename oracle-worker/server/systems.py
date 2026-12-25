"""ONE SYSTEM, ASKED FOR BY NAME (docs/oracle.md "One system, by name"): X0's, not Plutto's.

They type "/vedic will I move this year?" in the chat; X0 sends the question with `system: "bphs"`. Four kinds:

  A LENS        an engine tradition (bphs, kp, western, chinese, mandala): Plutto's own single-tradition pipeline
                (process_oracle_query with system=lens), whose router searches and picks inside that tradition only
  A WHOLE ONE   one of the ~95 whole systems in the subsystem index (kabbalah, numerology, mayan, humandesign, ...):
                Plutto's router, asked with the system named in the words it routes, so the shortlist holds it and the
                router's rule ("they named a tradition: only its subsystems") keeps the reading to it
  A DRAW        tarot, iching, runes, ogham, lenormand, geomancy: the router is asked for that draw
  THE SHELLS    X0's own throw (moment.py)

The reply reads THE SYSTEM at the top of its prompt: read only through this one, in its own terms. A system that is not
here is refused at the door (400, bad_request), so a typo never reaches the pipeline as a whole reading.
"""
from __future__ import annotations

import re
from functools import lru_cache
from typing import Dict, Optional

from .principles import lines

LENSES = {"bphs": "Vedic astrology", "kp": "KP astrology", "western": "Western astrology", "chinese": "BaZi",
          "mandala": "Astrocartography"}
SHELLS = "shells"
_KIND = re.compile(r"\s*\((?:birth|moment|cast|practice|body)\b[^)]*\)\s*$")


@lru_cache(maxsize=1)
def known() -> Dict[str, Dict[str, str]]:
    """Every system a turn can be read through: id -> {kind, label}."""
    from app.services.oracle import subsystems as SS
    out: Dict[str, Dict[str, str]] = {sid: {"kind": "lens", "label": label} for sid, label in LENSES.items()}
    for it in SS.items():
        if it.get("section") is None and not it.get("cast") and it["system"] not in out:
            head = str(it.get("line") or it["system"]).split(" | ", 1)[-1].split(":")[0]       # "kabbalah | Kabbalah (birth, ...): ..."
            label = _KIND.sub("", head).strip() or it["system"]
            out[it["system"]] = {"kind": "whole", "label": label}
    for deck, label in SS.DRAWS.items():
        out[deck] = {"kind": "draw", "label": label}
    out[SHELLS] = {"kind": "shells", "label": "The shells (Mérìndínlógún)"}
    return out


def of(system: Optional[str]) -> Optional[Dict[str, str]]:
    if not system:
        return None
    k = known().get(system)
    return dict(k, id=system) if k else None


def routed(s: Dict[str, str], message: str) -> str:
    """The words the router reads: the system named, so it is found and kept to. The reply still reads their own words."""
    if s["kind"] == "whole":
        return f"Read this only through {s['label']} ({s['id']}), nothing else: {message}"
    if s["kind"] == "draw":
        return f"Draw {s['label']} for me ({s['id']}) and read it: {message}"
    return message


# How a system asked for by name is read (principles.py).
DRAW_PRINCIPLES = (
    "Make the draw the heart of the reply, read in its own terms; anything else you know stays behind it.",
)
SYSTEM_PRINCIPLES = (
    "Read only from this system: what it says about them, in its own terms, named once.",
    "Bring in no other tradition and offer none; when what you have is thin, read what it does say.",
)


def brief(s: Dict[str, str]) -> str:
    """THE SYSTEM, for the top of what the reply reads."""
    if s["kind"] in ("draw", "shells"):
        return f"THE SYSTEM — they asked for {s['label']} for this.\n{lines(DRAW_PRINCIPLES)}"
    return f"THE SYSTEM — they asked to be read through {s['label']} alone.\n{lines(SYSTEM_PRINCIPLES)}"
