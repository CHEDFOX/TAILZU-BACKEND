"""The moment and the shells (server/moment.py, server/answer.py), and today (server/today.py, POST /v1/today).

  - a question that wants a yes or a no is told apart from a when/what/why question and from a request made of the oracle, in English, Hinglish
    and Hindi
  - the shells: sixteen, the same seed throws the same, the odù is the number mouth up; asked for in a turn, the throw is the heart of the reply
  - a yes-or-no question with a chart gets the chart of the minute it was asked at the top of what the reply reads, and its time comes back
  - today: the model's line when it passes the guard, the written line when it names anything technical or invents their day; the hour to
    leave alone on the real sunrise; kept for the day
"""
import json

import pytest

from app.core import llm
from app.services.oracle import pipeline

from conftest import signed
from server import moment, today as today_mod

BIRTH = {"year": 1994, "month": 7, "day": 13, "hour": 9, "minute": 30, "lat": 19.07, "lng": 72.87, "place": "Mumbai"}


@pytest.mark.parametrize("q", ["Will I get the Pune job?", "Should I move this year?", "Is he the one?", "so will it work out",
                               "kya mujhe naukri milegi?", "Kya meri shaadi is saal hogi", "क्या मुझे नौकरी मिलेगी?"])
def test_a_yes_or_no_question(q):
    assert moment.wants_moment(q)


@pytest.mark.parametrize("q", ["When will I get married?", "What does my year look like?", "Why do I feel stuck?", "Tell me about my career",
                               "Can you read my chart?", "Will you tell me about love?", "Do you know my birth star?", "hi", ""])
def test_not_a_yes_or_no_question(q):
    assert not moment.wants_moment(q)


@pytest.mark.parametrize("q", ["Throw the shells: should I move?", "cast the cowries for me", "kauri phenko", "कौड़ी फेंको"])
def test_asking_for_the_shells(q):
    assert moment.wants_shells(q)


def test_the_throw():
    a, b = moment.throw("s1"), moment.throw("s1")
    assert a == b and len(a) == 16 and a != moment.throw("s2")
    assert moment.odu_of([True] * 9 + [False] * 7).startswith("Osa — nine")
    assert moment.odu_of([False] * 16).startswith("Okanran")
    assert moment.odu_of([True] * 16).startswith("Irete — sixteen")
    c = moment.shells_cast("u1:oracle", "should I move?", "2026-12-03 10:00")
    assert c["up"] == sum(c["shells"]) and c["picks"][0]["label"] == f"{c['up']} of 16 mouth up"
    assert c["brief"].startswith("THE THROW") and str(c["up"]) in c["brief"]


@pytest.fixture
def seen(monkeypatch):
    s = {}

    async def fake_pipeline(message, birth, history, system, **kw):
        return {"system_prompt": "You are The Oracle.", "intent": {"question_type": "yes_no"}, "deep": False, "tier": "focused", "route_state": {}}

    class Stream:
        closed = False

        async def aiter_lines(self):
            yield "data: " + json.dumps({"choices": [{"delta": {"content": "Yes, after the 20th."}}]})
            yield "data: [DONE]"

        async def __aexit__(self, *a):
            pass

    async def fake_open(client, role, payload, session=None, passes=None):
        s["system"] = payload["messages"][0]["content"]
        return Stream(), Stream(), "m"

    monkeypatch.setattr(pipeline, "process_oracle_query", fake_pipeline)
    monkeypatch.setattr(llm, "open_stream", fake_open)
    return s


def _result(client, body):
    raw, headers = signed("/v1/answer", body)
    with client.stream("POST", "/v1/answer", content=raw, headers=headers) as r:
        return [json.loads(x) for x in r.iter_lines() if x][-1]["result"]


def test_a_yes_or_no_question_is_read_from_the_minute_it_was_asked(client, seen):
    r = _result(client, {"message": "Will I get the Pune job?", "session": "u1:oracle", "birth": BIRTH})
    assert seen["system"].startswith("THE MOMENT")
    assert r["moment"]["verdict"] and r["moment"]["at_ms"] > 0 and r["shells"] is None


def test_without_a_chart_there_is_no_moment(client, seen):
    r = _result(client, {"message": "Will I get the Pune job?", "session": "u1:oracle"})
    assert r["moment"] is None and not seen["system"].startswith("THE MOMENT")


def test_the_shells_thrown_in_a_turn(client, seen):
    r = _result(client, {"message": "Throw the shells: should I move this year?", "session": "u1:oracle", "birth": BIRTH})
    assert seen["system"].startswith("THE THROW")
    assert len(r["shells"]) == 16 and r["cast"]["deck"] == "shells" and r["cast"]["picks"][0]["position"].endswith("of 16 mouth up")
    assert r["moment"] is None          # the throw is the answer: no moment on top of it


def _today(client, body):
    raw, headers = signed("/v1/today", body)
    return client.post("/v1/today", content=raw, headers=headers)


def test_today_the_models_line_when_it_passes(client, monkeypatch):
    today_mod._KEPT.clear()
    calls = []

    async def fake(role, messages, **kw):
        calls.append(role)
        return "A soft day for asking. Say the thing before lunch.", "m"
    monkeypatch.setattr(llm, "complete", fake)
    r = _today(client, {"birth": BIRTH, "session": "u1:oracle"})
    assert r.status_code == 200
    d = r.json()
    assert d["line"] == "A soft day for asking. Say the thing before lunch." and d["written"] is True and calls == ["fast"]
    assert d["dead"]["start"] and d["dead"]["end"] and d["sun"]["rise"] and len(d["receipt"]) >= 3
    # kept for the day: asked again, no second call
    assert _today(client, {"birth": BIRTH, "session": "u1:oracle"}).json()["line"] == d["line"] and calls == ["fast"]


@pytest.mark.parametrize("bad", ["Your Moon in the 10th house says go.", "Send that message you left yesterday.", ""])
def test_today_the_written_line_when_the_model_names_the_machinery_or_invents(client, monkeypatch, bad):
    today_mod._KEPT.clear()

    async def fake(role, messages, **kw):
        return bad, "m"
    monkeypatch.setattr(llm, "complete", fake)
    d = _today(client, {"birth": BIRTH, "session": "u1:oracle"}).json()
    assert d["written"] is False and d["line"].split(".")[0] in ("A listening day", "A sharp day", "A soft day", "A working day", "A plain day")


def test_today_when_no_model_answers(client, monkeypatch):
    today_mod._KEPT.clear()

    async def down(*a, **k):
        raise llm.ModelsUnavailable("down")
    monkeypatch.setattr(llm, "complete", down)
    r = _today(client, {"birth": BIRTH, "session": "u1:oracle"})
    assert r.status_code == 200 and r.json()["written"] is False


def test_the_guard_refuses_technical_words():
    from server.today import guard_ok
    assert guard_ok("A plain day. Finish one thing.") and not guard_ok("Saturn says rest.")
