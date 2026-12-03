"""Suggestions and reels (server/reels.py): every system, subsystem and method in one loop; suggestions from the system asked; a reel written
for one person, paid, of its time."""
import asyncio
import json

import pytest

from server import reels as R

from conftest import signed

BIRTH = {"year": 1994, "month": 7, "day": 13, "hour": 9, "minute": 30, "lat": 19.07, "lng": 72.87, "name": "Aanya", "gender": "female"}


@pytest.fixture(autouse=True)
def no_meaning(monkeypatch):
    """No embeddings here: suggestions fall back to the words of the question, as they do on a server without the key."""
    from app.services.oracle import subsystems as SS

    async def none(*a, **k):
        return None
    monkeypatch.setattr(SS, "shortlist", none)


def test_the_catalog_is_every_system_subsystem_and_method_once():
    from app.services.oracle import subsystems as SS
    from app.services.oracle.systems_registry import _kind_and_region
    c = R.catalog()
    ids = [x["id"] for x in c]
    assert len(ids) == len(set(ids)) and len(c) > 450
    kinds = {x["kind"] for x in c}
    assert kinds == {"section", "whole", "facet", "draw", "shells"}
    # every engine subsystem (but readings of two charts), every whole system that reads a birth, a moment or a throw, every draw
    for it in SS.items():
        if it.get("cast"):
            assert it["id"] in ids
        elif it["section"] is None:
            assert (it["system"] in ids) == (_kind_and_region(it["system"])[0] not in ("body", "practice"))
        elif it["section"].endswith(":N"):
            assert all(f"{it['system']}.house_detail:{n}" in ids for n in range(1, 13))
        else:
            assert (it["id"] in ids) == ("needs partner" not in it["text"])
    assert "chiromancy" not in ids and "bphs.synastry" not in ids and "draw.shells" in ids
    assert R.item("kabbalah#path_letter")["line"] == "The Hebrew letter of your path"
    assert R.item("bphs.house_detail:7")["line"].startswith("Spouse, marriage")
    assert R.item("qimen")["fresh"] == "hour" and R.item("draw.tarot")["fresh"] == "hour" and R.item("bphs.yogas")["fresh"] == "day"


def test_a_system_asked_for_suggests_only_from_itself():
    s = asyncio.run(R.suggest("When will my career take off?", [], "bphs", {"picks": ["bphs.dasamsa"]}))
    assert len(s) == 3 and all(x["group"] == "bphs" for x in s)
    assert "bphs.dasamsa" not in [x["id"] for x in s]                  # never what the answer already used
    assert "bphs.house_detail:10" in [x["id"] for x in s]               # the words: career is the tenth house
    k = asyncio.run(R.suggest("What is my path?", [], "kabbalah", None))
    assert {x["id"] for x in k} == {"kabbalah#path_letter", "kabbalah#sephirah", "kabbalah#world"}
    t = asyncio.run(R.suggest("pull a card", [], "tarot", None))
    assert all(x["group"] == "draw" for x in t) and "draw.tarot" not in [x["id"] for x in t]


def test_with_no_system_they_come_from_what_the_answer_was_read_from():
    route = {"picks": ["bphs.navamsa", "mayan"], "systems": {"bphs": ["navamsa"], "mayan": []}, "cast": "tarot"}
    s = asyncio.run(R.suggest("Will I marry soon?", [], None, route))
    groups = [x["group"] for x in s]
    assert set(groups) <= {"bphs", "mayan", "draw"} and max(groups.count(g) for g in groups) <= 2
    assert "bphs.house_detail:7" in [x["id"] for x in s] and "draw.tarot" not in [x["id"] for x in s]
    assert sum(1 for x in s if "house_detail" in x["id"]) <= 1


def test_nothing_frightening_is_offered_unasked():
    for q in ("How long will I live?", "Will I be poor?", "death"):
        s = asyncio.run(R.suggest(q, [], "bphs", None))
        assert not any(w in (x["label"] + x["line"]).lower() for x in s for w in ("lifespan", "longevity", "poverty", "death"))


def test_a_reel_is_held_to_its_shape():
    good = json.dumps({"title": "Your yogas", "cover": "What they promise.", "pages": [{"heading": f"P{i}", "body": "words"} for i in range(5)]})
    assert R.parse_reel("Here it is:\n" + good + "\nDone.")["pages"][4] == {"heading": "P4", "body": "words"}
    assert R.parse_reel(json.dumps({"title": "x", "pages": [{"heading": "a", "body": "b"}]})) is None      # fewer than three pages
    assert R.parse_reel("no json") is None


def test_each_kind_computes_from_the_chart():
    for i in ("bphs.yogas", "bphs.house_detail:7", "kabbalah", "kabbalah#path_letter", "qimen#doors", "draw.tarot", "draw.shells"):
        data = R.computed(R.item(i), BIRTH, "s1", "2026-12-03 10:00")
        assert data.strip(), i
    assert "ONE METHOD OF IT: Path letter" in R.computed(R.item("kabbalah#path_letter"), BIRTH, "s1", "2026-12-03 10:00")
    assert "THE THROW" in R.computed(R.item("draw.shells"), BIRTH, "s1", "2026-12-03 10:00")


def test_the_reel_endpoint_writes_one_and_says_what_it_cost(client, monkeypatch):
    seen = {}

    async def fake_write(prompt, session):
        seen.update(prompt=prompt, session=session)
        return {"title": "Your yogas", "cover": "c", "pages": [{"heading": "h", "body": "b"}] * 5}, 0.0091, "anthropic/claude-sonnet-5.5@low"
    monkeypatch.setattr(R, "_write", fake_write)
    raw, headers = signed("/v1/reel", {"item": "bphs.yogas", "birth": BIRTH, "session": "u1:oracle", "language": "hi"})
    r = client.post("/v1/reel", content=raw, headers=headers)
    assert r.status_code == 200
    body = r.json()
    assert body["title"] == "Your yogas" and len(body["pages"]) == 5 and body["usd"] == pytest.approx(0.0101)
    assert body["item"]["id"] == "bphs.yogas" and body["item"]["fresh"] == "day"
    assert "Write in hi" in seen["prompt"] and "TODAY IS" in seen["prompt"] and seen["session"] == "u1:oracle"
    raw, headers = signed("/v1/reel", {"item": "no.such", "birth": BIRTH, "session": "u1:oracle"})
    assert client.post("/v1/reel", content=raw, headers=headers).status_code == 404


def test_the_catalog_endpoint_lists_what_x0_shows(client):
    raw, headers = signed("/v1/catalog", {})
    items = client.post("/v1/catalog", content=raw, headers=headers).json()["items"]
    assert len(items) == len(R.catalog()) and set(items[0]) == {"id", "label", "line", "system", "group", "fresh"}
