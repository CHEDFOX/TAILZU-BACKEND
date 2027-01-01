"""TODAY, FOR ONE PERSON: THE DAY'S LINE AND THE HOUR TO LEAVE ALONE (docs/oracle.md "Today").

    POST /v1/today   signed; the person's birth details and language -> { date, line, written, dead: {start, end, ...}, sun: {rise, set}, receipt }

Plutto's Home opens on the same two things (features/talks_back.py: `_knock` and the dead-hour department), and this is that, as data, for X0's
Chamen to draw in its own way. This file is the worker's own, not Plutto's: app/ is Plutto's byte for byte and a sync would overwrite a change
there, so what X0 adds lives under server/.

  THE LINE    two or three short sentences for the day, from the day itself (its lunar day, the Moon's star, the weekday) and the person's own
              chart (their Moon's star and room, their running period): one model call on the fast chain, Plutto's prompt. A line that names
              anything technical, or claims to know something about their day it cannot ("that message", "yesterday"), is refused by the
              guard, and the written line stands in (the lunar day's own advice): a model is a help here, never needed
  THE HOUR    Rahu kalam, on the REAL sunrise and sunset at their place (the engine's get_muhurta), as "13:51" to "15:14"
  RECEIPT     what it was read from, for a "How do you know?" behind a tap; the only place technical words appear

Kept per person, day and language in memory, so a page drawn twenty times a day asks once.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field

from .answer import Birth
from .principles import lines

# Plutto's guard words (features/notifications.py _BANNED, _INVENTED), copied: a line that says any of these is not used.
BANNED = (
    "astrolog", "horoscope", "zodiac", "vedic", "chinese astrology", "tarot",
    "planet", "mercury", "venus", "saturn", "jupiter", "mars retrograde",
    "house", "ascendant", "nakshatra", "dasha", "yoga", "dosha", "bazi",
    "hexagram", "rune", "sefirah", "chart", "natal", "transit", "moon sign",
    "sun sign", "numerolog", "tarot card", "oracle card", "cusp", "sidereal",
)
INVENTED = (
    "yesterday", "last night", "this morning", "still sitting", "still there",
    "still waiting", "you left", "you forgot", "you promised", "you said you would",
    "you have not", "haven't you", "isn't it", "that draft", "that email",
    "that message", "the trash", "the bin", "you keep putting off",
    "three weeks", "two days", "since monday", "again today", "unread",
)
# Plutto's written lines (talks_back.py TITHI_DO, _knock_fallback): what stands when no model line passes.
TITHI_DO = {"Ekadashi": "Eat light today; say less than you want to.", "Amavasya": "A dark-moon day. Start nothing; finish something.",
            "Purnima": "A full-moon day. Say the thing out loud.", "Pratipada": "A first day. Begin small.",
            "Chaturdashi": "The day before the turn. Clear the desk."}
ROOMS = {1: "yourself", 2: "money and what you say", 3: "courage and messages", 4: "home", 5: "what you make and love",
         6: "work and health", 7: "the other person", 8: "secrets and shared money", 9: "beliefs and far places",
         10: "work in the world", 11: "friends and gains", 12: "sleep and letting go"}
NAK = ["Ashwini", "Bharani", "Krittika", "Rohini", "Mrigashira", "Ardra", "Punarvasu", "Pushya", "Ashlesha", "Magha",
       "Purva Phalguni", "Uttara Phalguni", "Hasta", "Chitra", "Swati", "Vishakha", "Anuradha", "Jyeshtha", "Mula",
       "Purva Ashadha", "Uttara Ashadha", "Shravana", "Dhanishta", "Shatabhisha", "Purva Bhadrapada", "Uttara Bhadrapada", "Revati"]

LINE_MAX = 320
_KEPT: Dict[str, Dict[str, Any]] = {}
_KEPT_MAX = 4000


class TodayRequest(BaseModel):
    birth: Birth
    language: str = Field(default="en", max_length=16)
    session: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9:_\-]+$")


def guard_ok(text: str) -> bool:
    low = (text or "").lower()
    if not low or len(low) > LINE_MAX:
        return False
    return not any(b in low for b in BANNED) and not any(b in low for b in INVENTED)


def _safe(fn, default):
    try:
        return fn()
    except Exception:
        return default


def facts(engine) -> Dict[str, Any]:
    """What the day and the person's chart say, from the engine: the same facts Plutto's Home reads (talks_back._facts), the few the line needs."""
    planets = _safe(lambda: engine.planets, {}) or {}
    moon = planets.get("Moon") or {}
    mn = moon.get("nakshatra")
    return {
        "panch": _safe(lambda: engine.get_panchanga(None), {}) or {},
        "muh": _safe(lambda: engine.get_muhurta(None), {}) or {},
        "dasha": _safe(engine.get_vimshottari_dasha, {}) or {},
        "moon_nak": NAK[int(mn) % 27] if isinstance(mn, (int, float)) else str(mn or ""),
        "moon_house": int(moon.get("house") or 1),
        "sun_house": int((planets.get("Sun") or {}).get("house") or 1),
    }


def written_line(f: Dict[str, Any]) -> str:
    p = f["panch"]
    tithi = (p.get("tithi") or {}).get("tithi_name", "")
    nak = p.get("nakshatra") or {}
    first = "A listening day." if nak.get("nakshatra_name") == f["moon_nak"] else \
        {"Rakshasa": "A sharp day.", "Deva": "A soft day.", "Manushya": "A working day."}.get(nak.get("gana", ""), "A plain day.")
    return f"{first} {TITHI_DO.get(tithi, 'Finish one small thing before noon and let the afternoon be slow.')}"


def receipt(f: Dict[str, Any]) -> List[str]:
    p = f["panch"]
    nak, tithi, vara = p.get("nakshatra") or {}, p.get("tithi") or {}, p.get("vara") or {}
    own = nak.get("nakshatra_name") == f["moon_nak"]
    return [
        (f"The Moon today is in {nak.get('nakshatra_name', '')} (ruled by {nak.get('nakshatra_lord', '')}): your own birth star"
         if own else f"The Moon today is in {nak.get('nakshatra_name', '')} (ruled by {nak.get('nakshatra_lord', '')}); yours is in {f['moon_nak']}"),
        f"Lunar day: {tithi.get('paksha', '')} {tithi.get('tithi_name', '')}. {vara.get('vara', '')}, ruled by {vara.get('vara_lord', '')}",
        f"Running period: {(f['dasha'] or {}).get('dasha_string', '')}",
        "Rahu kalam on the real sunrise and sunset at your place",
        "Swiss Ephemeris · Lahiri · whole-sign houses",
    ]


# How the line is written (principles.py). guard_ok checks the words after.
TODAY_PRINCIPLES = (
    "Say in plain words what kind of day it is, then one thing to do or not to do today.",
    "Be oddly specific, never vague.",
    "What you know is yours to know: never name it, its tradition or any word that would need explaining.",
    "Never invent something that happened to them.",
    "Do not flatter, and do not frighten.",
)


def prompt(f: Dict[str, Any], language: str) -> str:
    p, d = f["panch"], f["dasha"] or {}
    nak, tithi, vara = p.get("nakshatra") or {}, p.get("tithi") or {}, p.get("vara") or {}
    known = "\n".join([
        f"Day: {vara.get('vara', '')}, ruled by {vara.get('vara_lord', '')}.",
        f"Lunar day: {tithi.get('paksha', '')} {tithi.get('tithi_name', '')} — {tithi.get('recommended_activity', '')}.",
        f"Moon's star today: {nak.get('nakshatra_name', '')} ({nak.get('nature', '')}; gana {nak.get('gana', '')}). The person's own Moon star: {f['moon_nak']}.",
        f"Their running period: {d.get('dasha_string', '')} (lords, outer to inner).",
        f"Their Moon sits in house {f['moon_house']} ({ROOMS.get(f['moon_house'])}); their Sun in house {f['sun_house']}.",
    ])
    return (
        "You are Chamen, an oracle who knows this one person well, and you write the line they read on your page today.\n\n"
        f"{lines(TODAY_PRINCIPLES)}\n\n"
        f"Two or three short sentences, under 45 words, no emoji, no title, no quotes, in the language whose code is '{language}'.\n\n"
        f"WHAT YOU KNOW:\n{known}"
    )


def _hours(hhmm: Any) -> Optional[str]:
    return hhmm if isinstance(hhmm, str) and re.fullmatch(r"\d{1,2}:\d{2}", hhmm) else None


async def today(req: TodayRequest) -> Dict[str, Any]:
    from app.core import llm
    from app.services.oracle.engine_cache import get_cached_engine

    b = req.birth
    engine, _ = get_cached_engine(datetime(b.year, b.month, b.day, b.hour, b.minute), float(b.lat), float(b.lng))
    f = facts(engine)
    muh = f["muh"]
    date = str(muh.get("date") or "")
    key = f"{b.year}-{b.month}-{b.day}-{b.hour}-{b.minute}-{b.lat:.3f}-{b.lng:.3f}|{date}|{req.language}"
    if key in _KEPT:
        return _KEPT[key]

    line, written = "", False
    try:
        raw, _model = await llm.complete("fast", [{"role": "system", "content": prompt(f, req.language)}, {"role": "user", "content": "Today."}],
                                         session=req.session, max_tokens=160, temperature=0.9, timeout=20.0)
        line = re.sub(r"\s+", " ", (raw or "").strip().strip('"“”'))
        written = guard_ok(line)
    except Exception:
        written = False
    if not written:
        line = written_line(f)

    rk = (muh.get("inauspicious") or {}).get("rahu_kalam") or {}
    out = {
        "date": date,
        "line": line,
        "written": written,
        "dead": {"start": rk.get("start_time"), "end": rk.get("end_time"), "start_hour": rk.get("start_hour"), "end_hour": rk.get("end_hour"),
                 "why": "Not a time to begin anything new."} if rk.get("start_time") else None,
        "sun": {"rise": _hours(muh.get("sunrise")), "set": _hours(muh.get("sunset"))},
        "receipt": receipt(f),
    }
    _KEPT[key] = out
    if len(_KEPT) > _KEPT_MAX:
        _KEPT.pop(next(iter(_KEPT)))
    return out
