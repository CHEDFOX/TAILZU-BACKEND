"""SUGGESTIONS AND REELS: EVERY SYSTEM, SUBSYSTEM AND METHOD THE ORACLE KNOWS, IN ONE LOOP (docs/oracle.md "Suggestions and reels"). X0's.

  catalog()     one pass over the subsystem index (app/services/oracle/subsystems.py), which is built from the systems registry: every
                engine subsystem ("bphs.yogas"), each of the twelve houses ("bphs.house_detail:7"), every whole system ("kabbalah") and each
                of its methods ("kabbalah#path_letter"), every draw ("draw.tarot") and the shells. Nothing is listed by hand: a system added
                to the registry is a suggestion and a reel with no change here. Left out: the body readings (a palm, a face) and the practices
                (tea leaves, a pendulum), which read something that is not in a birth chart; a reel from them would be made up
  suggest()     after an answer: up to three items, FROM THE SYSTEM THAT WAS ASKED (/vedic: Vedic only), else from the systems the router
                read the answer from; nearest in meaning to what was asked (the router's own shortlist), never what the answer already used.
                No model call: it is free
  reel()        one item, written for one person: the item computed from their chart (the engine, or the system's deep profile, or the draw
                laid now), with what is happening for them now, written by the chat model as a cover and five pages. It is paid (X0 charges
                what it costs) and it is of its time: a reel of a moment, a throw or a draw is kept an hour, any other a day (`fresh`)
"""
from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from functools import lru_cache
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

from .errors import WorkerError
from .principles import lines

_SKIP_KINDS = {"body", "practice"}
_HOUR = "hour"
_DAY = "day"
REEL_MACHINERY_USD = 0.001
_TWO = "needs partner"                                         # a reading of two charts: not from one person's
# Never offered unasked: a chip that says "your lifespan" or "the poverty combinations" under an answer frightens before it helps. They can
# still be asked about in the chat.
_UNASKED = re.compile(r"lifespan|longevity|poverty|daridra|death|maraka|mortal|balarishta|arishta|female horoscopy|widow", re.I)
_NOW_WORDS = re.compile(r"\b(this very moment|right now|this moment|now)\b", re.I)


def _yours(s: str) -> str:
    """The index speaks of "them"; a chip speaks to the person."""
    s = re.sub(r"\btheir\b", "your", s)
    s = re.sub(r"\bthey\b", "you", s)
    s = re.sub(r"\bthem\b", "you", s)
    return s[:1].upper() + s[1:] if s else s


def _title(s: str) -> str:
    s = s.replace("_", " ").strip()
    return s[:1].upper() + s[1:]


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


@lru_cache(maxsize=1)
def catalog() -> List[Dict[str, Any]]:
    """Every suggestion there is, in index order: {id, group, system, label, line, kind, fresh} (+ base, facet, house, deck)."""
    from app.services.oracle import subsystems as SS
    from app.services.oracle.systems_registry import SYSTEMS, _kind_and_region
    try:
        from app.services.oracle.section_catalog import describe
    except Exception:
        describe = lambda _f: ""  # noqa: E731
    sys_label = lambda sid: str((SYSTEMS.get(sid) or {}).get("label") or sid)  # noqa: E731
    out: List[Dict[str, Any]] = []
    for it in SS.items():
        line = str(it.get("line") or "").split(" | ", 1)[-1]
        what = line.split(": ", 1)[1] if ": " in line else line
        if it.get("cast"):
            deck = it["cast"]
            out.append({"id": it["id"], "group": "draw", "system": "Draws", "label": SS.DRAWS.get(deck, _title(deck)),
                        "line": f"{SS.DRAWS.get(deck, deck)}, laid for you now", "kind": "draw", "deck": deck, "fresh": _HOUR})
            continue
        sid = it["system"]
        if it["section"] is None:                               # a whole system, then each of its methods
            kind, _region = _kind_and_region(sid)
            if kind in _SKIP_KINDS:
                continue
            fresh = _HOUR if kind in ("moment", "cast") else _DAY
            label = re.sub(r"\s*\((?:this moment|world|markets|era)\)$", "", sys_label(sid))
            facets = list(dict.fromkeys(x.strip().split(":")[0] for x in str(SYSTEMS[sid]["sections"]).replace("\n", " ").split(",") if x.strip()))
            out.append({"id": sid, "group": sid, "system": label, "label": label, "line": f"Your {label} reading, whole",
                        "kind": "whole", "base": sid, "fresh": fresh})
            for f in facets:
                d = describe(f) or ""
                out.append({"id": f"{sid}#{f}", "group": sid, "system": label, "label": _title(f),
                            "line": _yours(d) if d else f"{_title(f)}, in {label}", "kind": "facet", "base": sid,
                            "facet": f, "fresh": fresh})
            continue
        label = sys_label(sid)
        sec = it["section"]
        if _TWO in (it.get("text") or ""):
            continue
        fresh = _HOUR if _NOW_WORDS.search(it.get("text") or "") and "moment" in (it.get("text") or "") else _DAY
        if sec.endswith(":N"):                                  # one house: each of the twelve
            base = sec.split(":")[0]
            try:
                from app.services.core.constants import HOUSES
            except Exception:
                HOUSES = {}
            for n in range(1, 13):
                h = HOUSES.get(n) or {}
                means = ", ".join(x for x in [str(h.get("meaning") or "").strip()] + [str(v).lower() for v in (h.get("signifies") or [])[:3]] if x)
                out.append({"id": f"{sid}.{base}:{n}", "group": sid, "system": label, "label": f"Your {_ordinal(n)} house",
                            "line": _yours(means) if means else f"The {_ordinal(n)} house in depth", "kind": "section",
                            "section": f"{base}:{n}", "house": n, "fresh": fresh})
            continue
        short = what.split(" — ")[0]
        out.append({"id": it["id"], "group": sid, "system": label, "label": _title(sec.replace("_full", "")),
                    "line": _yours(short), "kind": "section", "section": sec, "fresh": fresh})
    out.append({"id": "draw.shells", "group": "draw", "system": "Draws", "label": "The shells", "line": "Sixteen cowries, thrown for you now",
                "kind": "shells", "fresh": _HOUR})
    return out


@lru_cache(maxsize=1)
def _by_id() -> Dict[str, Dict[str, Any]]:
    return {c["id"]: c for c in catalog()}


def item(item_id: str) -> Optional[Dict[str, Any]]:
    return _by_id().get(item_id)


def public(c: Dict[str, Any]) -> Dict[str, str]:
    """What X0 shows of an item."""
    return {"id": c["id"], "label": c["label"], "line": c["line"], "system": c["system"], "group": c["group"], "fresh": c["fresh"]}


def _rotate(xs: List[Any], seed: str) -> List[Any]:
    if not xs:
        return xs
    k = int(hashlib.sha1(seed.encode("utf-8")).hexdigest()[:8], 16) % len(xs)
    return xs[k:] + xs[:k]


_STOP = {"will", "when", "what", "where", "which", "should", "would", "could", "have", "this", "that", "with", "from", "your", "about",
         "tell", "does", "there", "they", "them", "their", "into", "soon", "take", "make", "know", "want", "going", "really", "more", "much",
         "read", "reading", "chart", "please", "kya", "hoga", "hogi", "mera", "meri", "mujhe"}


def _words(text: str) -> set:
    return {w[:4] for w in re.findall(r"[a-z]{4,}", (text or "").lower()) if w not in _STOP}


@lru_cache(maxsize=1)
def _said() -> Dict[str, set]:
    """What each item says it reads, as word stems: its label, its line and the index's spots for it."""
    from app.services.oracle import subsystems as SS
    spots = {it["id"]: " ".join(it.get("spots") or []) for it in SS.items()}
    try:
        from app.services.core.constants import HOUSES
    except Exception:
        HOUSES = {}
    out = {}
    for c in catalog():
        if c.get("house"):                                      # a house says what that house signifies, not what all twelve do
            h = HOUSES.get(c["house"]) or {}
            out[c["id"]] = _words(f"{h.get('meaning', '')} " + " ".join(str(x) for x in h.get("signifies") or []))
            continue
        out[c["id"]] = _words(f"{c['label']} {c['line']} {spots.get(c.get('base') or c['id'], '')}")
    return out


def _by_words(message: str, pool: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    want = _words(message)
    if not want:
        return []
    said = _said()
    scored = [(len(want & said.get(c["id"], set())), i, c) for i, c in enumerate(pool)]
    return [c for n, _i, c in sorted(scored, key=lambda x: (-x[0], x[1])) if n > 0]


async def suggest(message: str, history: Optional[List] = None, system: Optional[str] = None,
                  route: Optional[Dict] = None, k: int = 3) -> List[Dict[str, str]]:
    """Up to k items for after an answer. `system` is the one asked for (systems.py id), `route` what the answer was read from."""
    from app.services.oracle import subsystems as SS
    from . import systems as one
    chosen = one.of(system)
    route = route if isinstance(route, dict) else {}
    used = set(str(p).split(":")[0] if str(p).endswith(":N") else str(p) for p in (route.get("picks") or []))
    if chosen:
        groups = {"draw"} if chosen["kind"] in ("draw", "shells") else {chosen["id"]}
        if chosen["kind"] == "draw":
            used.add(f"draw.{chosen['id']}")
        elif chosen["kind"] == "shells":
            used.add("draw.shells")
        else:
            used.add(chosen["id"])                              # asked /kabbalah: its methods, not the whole reading again
    else:
        groups = set((route.get("systems") or {}).keys()) or {"bphs"}
        if route.get("cast"):
            groups.add("draw")
            used.add(f"draw.{route['cast']}")
    pool = [c for c in catalog() if c["group"] in groups and c["id"] not in used and not _UNASKED.search(f"{c['id']} {c['label']} {c['line']}")]
    if not pool:
        return []
    seed = f"{message}|{sorted(groups)}"
    ranked: List[Dict[str, Any]] = []
    try:
        only = next(iter(groups)) if len(groups) == 1 and "draw" not in groups else None
        near = await SS.shortlist(message, history, 40, only=only)
    except Exception:
        near = None
    for it in near or []:
        if it.get("cast") or not it.get("system"):
            continue
        sid = it["system"]
        if sid not in groups:
            continue
        if it["section"] is None:                               # a whole system: its methods, after the whole
            ranked += [c for c in pool if c.get("base") == sid]
        elif it["section"].endswith(":N"):
            continue
        elif it["id"] in _by_id():
            ranked.append(_by_id()[it["id"]])
    # No meaning to hand (or not enough): the words they used, against what each item says it reads; then each system's own first readings
    # (the index lists the central ones first), in turn.
    ranked += _by_words(message, pool)
    firsts: List[Dict[str, Any]] = []
    for g in sorted(groups):
        firsts += _rotate([c for c in pool if c["group"] == g][:12], seed + g)
    ranked += firsts
    out: List[Dict[str, str]] = []
    seen: set = set()
    houses = 0
    per_group: Dict[str, int] = {}
    cap = k if len(groups) == 1 else max(1, k - 1)              # several systems: no one of them takes every place
    for c in ranked:
        if c["id"] in seen or c["id"] in used or c not in pool:
            continue
        if per_group.get(c["group"], 0) >= cap or (c.get("house") and houses >= 1):     # one house at most: twelve are one idea
            continue
        houses += 1 if c.get("house") else 0
        seen.add(c["id"])
        per_group[c["group"]] = per_group.get(c["group"], 0) + 1
        out.append(public(c))
        if len(out) >= k:
            break
    return out


# ─── The reel ───

class ReelBirth(BaseModel):
    year: int = Field(ge=1800, le=2100)
    month: int = Field(ge=1, le=12)
    day: int = Field(ge=1, le=31)
    hour: int = Field(ge=0, le=23)
    minute: int = Field(ge=0, le=59)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    name: Optional[str] = Field(default=None, max_length=80)
    gender: Optional[str] = Field(default=None, max_length=20)
    place: Optional[str] = Field(default=None, max_length=120)


class ReelRequest(BaseModel):
    item: str = Field(min_length=1, max_length=80, pattern=r"^[a-z0-9_.:#]+$")
    birth: ReelBirth
    session: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9:_\-]+$")
    language: str = Field(default="en", max_length=16)


def computed(c: Dict[str, Any], birth: Dict[str, Any], session: str, minute: str) -> str:
    """The item, computed for them now: what the reel is written from."""
    from app.services.oracle.engine_cache import get_cached_engine
    from app.services.oracle.pipeline import _build_sections
    from app.services.oracle.signatures import deep_signature
    name = birth.get("name") or ""
    if c["kind"] == "section":
        eng, _ = get_cached_engine(datetime(birth["year"], birth["month"], birth["day"], birth["hour"], birth["minute"]),
                                   float(birth["lat"]), float(birth["lng"]))
        extras = {k: birth[k] for k in ("name", "gender") if birth.get(k)}
        return _build_sections(eng, c["group"], [c["section"]], "general", extras) or ""
    if c["kind"] in ("whole", "facet"):
        from app.services.oracle import subsystems as SS
        SS.items()                                                # the registry's late systems are registered with the index
        body = deep_signature(c["base"], birth, name) or ""
        if c["kind"] == "facet" and body:
            body += f"\n\nTHIS REEL IS ABOUT ONE METHOD OF IT: {c['label']} ({c['line']}). Read that part; the rest is context."
        return body
    if c["kind"] == "draw":
        from app.services.oracle.cast import cast as lay, seed_for
        laid = lay(c["deck"], "", seed_for(session, c["id"], minute), "general")
        return (laid or {}).get("brief") or ""
    if c["kind"] == "shells":
        from .moment import shells_cast
        return shells_cast(session, c["id"], minute)["brief"]
    return ""


def now_block(birth: Dict[str, Any], today: str) -> str:
    """What is happening for them now (the sky today, against their chart): a reel of this day, not of every day."""
    from app.services.oracle.engine_cache import get_cached_engine
    from app.services.oracle.pipeline import _build_sections
    try:
        eng, _ = get_cached_engine(datetime(birth["year"], birth["month"], birth["day"], birth["hour"], birth["minute"]),
                                   float(birth["lat"]), float(birth["lng"]))
        t = _build_sections(eng, "bphs", ["transits"], "general", {}) or ""
    except Exception:
        t = ""
    return f"TODAY IS {today}.\n" + (t[:1400] if t else "")


# How a reel is written (principles.py).
REEL_PRINCIPLES = (
    "Speak to them as you.",
    "Use only what the data says: never invent an event, a person or a date.",
    "Open with what this is and what it shows about them, then read the data, one idea a page.",
    "Tie it to now on one page, and end with one thing to do or notice.",
    "Put a technical word in plain words beside it, once.",
    "Never frighten, never guarantee, and give no health or money instructions.",
)


def reel_prompt(c: Dict[str, Any], data: str, now: str, language: str) -> str:
    lang = "English" if language in ("", "en", "auto") else language
    return f"""You are Chamen, an oracle who speaks plainly and warmly, writing one reel: a short story of pages someone swipes through on a phone.
It is about "{c['label']}" in {c['system']} ({c['line']}), for the person whose computed data is below.

{lines(REEL_PRINCIPLES)}

Write in {lang}. Answer with JSON only: five pages, a heading of two to five words, a body of 35 to 70 words.
{{"title": "a title of two to six words", "cover": "one sentence: what this reel reads for them", "pages": [{{"heading": "...", "body": "..."}}]}}

THE DATA (computed from their birth details; nothing else about them is known):
{data[:6000]}

WHAT IS HAPPENING NOW:
{now}"""


def parse_reel(text: str) -> Optional[Dict[str, Any]]:
    """The model's JSON, held to its shape: a title, a cover line, three to eight pages of heading and body."""
    t = (text or "").strip()
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        return None
    try:
        r = json.loads(t[a:b + 1])
    except ValueError:
        return None
    if not isinstance(r, dict):
        return None
    pages = [{"heading": str(p.get("heading") or "").strip()[:80], "body": str(p.get("body") or "").strip()[:900]}
             for p in (r.get("pages") or []) if isinstance(p, dict) and str(p.get("body") or "").strip()][:8]
    title = str(r.get("title") or "").strip()[:80]
    if len(pages) < 3 or not title:
        return None
    return {"title": title, "cover": str(r.get("cover") or "").strip()[:240], "pages": pages}


async def _write(prompt: str, session: str) -> (Optional[Dict[str, Any]], float, Optional[str]):
    """The chat model, streamed so its cost is reported: (the reel, dollars, the model)."""
    import httpx
    from app.core import llm
    from .reply import _THINKING_HEADROOM
    payload = {"messages": [{"role": "user", "content": prompt}], "max_tokens": 1800 + _THINKING_HEADROOM, "temperature": 0.8,
               "usage": {"include": True}}
    text, usd, model = "", 0.0, None
    async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=15.0)) as client:
        resp, cm, model = await llm.open_stream(client, "chat", payload, session=session)
        try:
            async for line in resp.aiter_lines():
                if not line.startswith("data: ") or line[6:].strip() == "[DONE]":
                    continue
                try:
                    chunk = json.loads(line[6:])
                except ValueError:
                    continue
                cost = (chunk.get("usage") or {}).get("cost")
                if isinstance(cost, (int, float)):
                    usd = float(cost)
                text += (((chunk.get("choices") or [{}])[0].get("delta") or {}).get("content")) or ""
        finally:
            await cm.__aexit__(None, None, None)
    return parse_reel(text), usd, model


async def reel(req: ReelRequest, now: Optional[datetime] = None) -> Dict[str, Any]:
    from app.core import llm
    c = item(req.item)
    if not c:
        raise WorkerError("not_found", "There is no such reading.", 404)
    birth = req.birth.model_dump()
    now = now or datetime.now(timezone.utc).replace(tzinfo=None)
    minute = now.strftime("%Y-%m-%d %H:%M")
    data = computed(c, birth, req.session, minute)
    if not data.strip():
        raise WorkerError("no_data", "This reading can't be made from your chart.", 422)
    prompt = reel_prompt(c, data, now_block(birth, now.strftime("%A %d %B %Y")), (req.language or "en").lower())
    spent = 0.0
    try:
        out, usd, model = await _write(prompt, req.session)
        spent += usd
        if out is None:                                        # one more try: a reel that is not a reel is not charged as one twice
            out, usd, model = await _write(prompt + "\n\nJSON ONLY.", req.session)
            spent += usd
    except llm.ModelsUnavailable:
        raise WorkerError("models_down", "The oracle can't reach a model right now. Nothing was charged; try again in a moment.", 503)
    if out is None:
        raise WorkerError("failed", "That reading couldn't be written just now. Try again in a moment.", 502)
    return {**out, "item": public(c), "model": model, "usd": round(spent + REEL_MACHINERY_USD, 5)}
