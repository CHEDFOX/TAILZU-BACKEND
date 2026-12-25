"""TWO THINGS ADDED TO A TURN, BY THE WORKER'S OWN LAYER (docs/oracle.md "The moment, and the shells"): X0's, not Plutto's.

  THE MOMENT   a question that wants a yes or a no ("Will I get the Pune job?", "kya mujhe shift karna chahiye?") gets Prashna: the chart of the
               minute it was asked, at their place (the engine's cast_prashna_refined, through Plutto's own section builder). Its verdict is
               handed to the reply as THE MOMENT, at the top of what it reads, so the answer leads with it. Plutto's router reaches Prashna
               only when a birth chart cannot settle a question; for someone whose chart is known it never did, and a yes-or-no question
               deserves the answer of the moment it was asked in
  THE SHELLS   "throw the shells" casts sixteen cowries (Mérìndínlógún, from Ile-Ife), the way the worker already lays tarot in a chat: seeded
               by the conversation, the question and the minute, so a retried message gets the same throw. The number mouth up names one of
               sixteen odù, read with Plutto's own lines (features/talks_back.py ODU), and handed to the reply as THE THROW

Pure where it can be (wants_moment, wants_shells, throw), so every rule is a test (tests/test_moment.py).
"""
from __future__ import annotations

import hashlib
import random
import re
import time
from typing import Any, Dict, List, Optional

from .principles import lines

# Plutto's sixteen odù (talks_back.py ODU): how many land mouth up, and the oldest meaning of that number.
ODU = ["Okanran — one up. No. Not like this.", "Eji Oko — two. Two roads; you already know which.", "Ogunda — three. Cut it. Cleanly.",
       "Irosun — four. Wait. The ground is wet.", "Oshe — five. Yes, and it costs something.", "Obara — six. Say less; it is already yours.",
       "Odi — seven. Close the door you keep checking.", "Eji Ogbe — eight. The oldest yes there is. Slower than you want.",
       "Osa — nine. Something leaves. Let it.", "Ofun — ten. Too much. Give some away.", "Owonrin — eleven. The thing is upside down; so turn it.",
       "Ejila Sebora — twelve. Fire. Don't add to it.", "Ika — thirteen. Someone is not telling you. Ask directly.",
       "Oturupon — fourteen. Rest is the answer.", "Ofun Kanran — fifteen. Finish before you start the next.", "Irete — sixteen. All up. Go."]

# A yes-or-no question: opens with an auxiliary (English), or asks with kya/क्या and ends on a verb of becoming or should (Hindi, Hinglish).
_YES_NO_EN = re.compile(r"^\s*(?:but\s+|so\s+|and\s+)?(will|would|should|shall|can|could|is|isn't|am|are|aren't|was|were|do|does|did|has|have|had|may|might|must)\b", re.I)
# Asked OF the oracle, not about their life: a request ("can you read my chart?"), not a question with a yes or a no.
_TO_US = re.compile(r"^\s*(?:but\s+|so\s+|and\s+)?(can|could|would|will|do|did|are|have)\s+(you|u|chamen)\b", re.I)
_OPEN_EN = re.compile(r"^\s*(when|what|why|how|where|who|which|whom|whose|tell me|describe|explain|read)\b", re.I)
_YES_NO_HI = re.compile(r"\b(kya|kyaa)\b.*\b(hoga|hogi|honge|milega|milegi|milenge|chahiye|karunga|karungi|sakta|sakti|sakte|hai|hain|ho jayega|ho jayegi)\b", re.I)
_YES_NO_DEVA = re.compile(r"क्या.*(होगा|होगी|मिलेगा|मिलेगी|चाहिए|सकता|सकती|है)")
_SHELLS = re.compile(r"\b(shells?|cowries?|cowrie|kauri|kaudi|kaudiyan|kodi|merindilogun|m[eé]r[iì]nd[ií]nl[oó]g[uú]n)\b|कौड़ी|कौड़ियाँ", re.I)


def wants_shells(text: str) -> bool:
    return bool(_SHELLS.search(text or ""))


def wants_moment(text: str) -> bool:
    """A question that wants a yes or a no. A when/what/why question does not: it wants a reading, not a verdict."""
    t = (text or "").strip()
    if not t or len(t) > 400 or _OPEN_EN.search(t) or _TO_US.search(t):
        return False
    return bool(_YES_NO_EN.search(t) or _YES_NO_HI.search(t) or _YES_NO_DEVA.search(t))


def throw(seed: str) -> List[bool]:
    """Sixteen cowries: True is mouth up. The same seed throws the same."""
    rng = random.Random(int(hashlib.sha1(seed.encode("utf-8")).hexdigest()[:12], 16))
    return [rng.random() < 0.5 for _ in range(16)]


def odu_of(shells: List[bool]) -> str:
    return ODU[max(0, sum(1 for s in shells if s) - 1)]


# How a throw and a moment are read (principles.py).
THROW_PRINCIPLES = (
    "Make the throw the heart of the reply, in a few short sentences in your own voice.",
    "Say the number that came up.",
    "Let the chart behind it deepen it, never replace it.",
)
MOMENT_PRINCIPLES = (
    "Lead with the answer this gives, in plain words: yes, no or not yet, and when, if it says.",
    "Let the birth chart deepen it, and say so plainly when the two disagree.",
    "Never name Prashna or any technical term unless they ask how you know.",
)


def shells_cast(session: str, question: str, minute: Optional[str] = None) -> Dict[str, Any]:
    """The throw, its odù, and the brief the reply reads it from."""
    minute = minute or time.strftime("%Y-%m-%d %H:%M", time.gmtime())
    shells = throw(f"shells|{session}|{question}|{minute}")
    up = sum(1 for s in shells if s)
    line = odu_of(shells)
    name = line.split(" — ")[0]
    brief = (f"THE THROW — you threw sixteen cowries for them just now (Mérìndínlógún, from Ile-Ife). {up} landed mouth up: {line}\n"
             + lines(THROW_PRINCIPLES))
    return {"deck": "shells", "title": "The shells", "spread_name": "Sixteen cowries",
            "picks": [{"label": f"{up} of 16 mouth up", "name": name, "reversed": False}],
            "shells": shells, "up": up, "brief": brief}


def moment_brief(engine) -> Optional[Dict[str, Any]]:
    """Prashna for this minute at their place, as THE MOMENT for the reply; None when the engine cannot cast it."""
    from app.services.oracle.sections_bphs import build_prashna
    try:
        read = build_prashna(engine)
    except Exception:
        return None
    if not read.strip():
        return None
    verdict = read.splitlines()[0].replace("Verdict:", "").strip()
    brief = ("THE MOMENT — they asked a question that wants a yes or a no, so the chart of the very minute they asked it was cast at their place "
             f"(Prashna). It reads:\n{read}\n" + lines(MOMENT_PRINCIPLES))
    return {"at_ms": int(time.time() * 1000), "verdict": verdict, "brief": brief}
