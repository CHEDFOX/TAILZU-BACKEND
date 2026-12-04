"""One answer (server/answer.py): the pipeline once, the reply streamed from the chat chain, and what comes back."""
import json

import pytest

from app.core import llm
from app.services.oracle import pipeline

from conftest import signed

BIRTH = {"year": 1994, "month": 7, "day": 13, "hour": 9, "minute": 30, "lat": 19.07, "lng": 72.87, "place": "Mumbai"}


class FakeStream:
    def __init__(self, pieces, cost=0.021):
        self.pieces, self.cost, self.closed = pieces, cost, False

    async def aiter_lines(self):
        for p in self.pieces:
            yield "data: " + json.dumps({"choices": [{"delta": {"content": p}}]})
        yield "data: " + json.dumps({"choices": [{"delta": {}, "finish_reason": "stop"}], "usage": {"cost": self.cost}})
        yield "data: [DONE]"

    async def __aexit__(self, *a):
        self.closed = True


@pytest.fixture
def stand_ins(monkeypatch):
    seen = {}

    async def fake_pipeline(message, birth, history, system, **kw):
        seen.update(message=message, birth=birth, history=history, system=system, **kw)
        return {"system_prompt": "You are The Oracle.", "intent": {"question_type": "timing", "language": "english"},
                "deep": False, "tier": "focused", "route_state": {"topic": "career", "picks": ["bphs.dasamsa"]},
                "cast": {"deck": "tarot", "title": "Tarot", "spread_name": "Three cards",
                         "picks": [{"label": "Past", "name": "The Tower", "reversed": True}]}}

    stream = FakeStream(["The user's question is clear. ", "January is your month. ", "Start the groundwork now."])

    async def fake_open(client, role, payload, session=None, passes=None):
        seen.update(role=role, payload=payload, session=session)
        return stream, stream, "anthropic/claude-sonnet-5.5@low"

    monkeypatch.setattr(pipeline, "process_oracle_query", fake_pipeline)
    monkeypatch.setattr(llm, "open_stream", fake_open)
    return seen, stream


def _events(client, body):
    raw, headers = signed("/v1/answer", body)
    with client.stream("POST", "/v1/answer", content=raw, headers=headers) as r:
        assert r.status_code == 200 and r.headers["content-type"].startswith("application/x-ndjson")
        return [json.loads(line) for line in r.iter_lines() if line]


def test_the_answer_streams_its_words_then_the_result(client, stand_ins):
    seen, stream = stand_ins
    ev = _events(client, {"message": "When should I apply?", "session": "u1:oracle", "birth": BIRTH,
                          "history": [{"role": "user", "content": "New job this year?"}, {"role": "assistant", "content": "It's open."}],
                          "last_route": {"picks": ["bphs.dasamsa"]}})
    kinds = [e["t"] for e in ev]
    assert kinds[:2] == ["status", "status"] and kinds[-1] == "result" and "text" in kinds
    words = "".join(e["text"] for e in ev if e["t"] == "text")
    assert words == "January is your month. Start the groundwork now."            # the leaked planning is dropped
    result = ev[-1]["result"]
    assert result["text"] == words and result["route_state"]["picks"] == ["bphs.dasamsa"] and result["chart"] is True
    assert result["model"] == "anthropic/claude-sonnet-5.5@low" and result["usd"] == pytest.approx(0.025)
    assert result["cast"]["picks"] == [{"position": "Past", "name": "The Tower", "reversed": True}]
    assert seen["birth"]["lat"] == 19.07 and seen["system"] == "plutto" and seen["session_id"] == "u1:oracle"
    assert seen["last_route"] == {"picks": ["bphs.dasamsa"]} and seen["role"] == "chat" and seen["session"] == "u1:oracle"
    assert seen["payload"]["messages"][-1] == {"role": "user", "content": "When should I apply?"}
    assert "THEIR LANGUAGE" in seen["payload"]["messages"][0]["content"] and stream.closed


def test_without_birth_details_the_engine_is_asked_without_a_chart(client, stand_ins):
    seen, _ = stand_ins
    ev = _events(client, {"message": "Will I be happy?", "session": "u2:oracle"})
    assert seen["birth"] is None and ev[-1]["result"]["chart"] is False


def test_one_json_when_not_streaming(client, stand_ins):
    raw, headers = signed("/v1/answer", {"message": "hi", "session": "u3:oracle", "stream": False})
    r = client.post("/v1/answer", content=raw, headers=headers)
    assert r.status_code == 200 and r.json()["text"].startswith("January")


def test_when_no_model_answers_the_stream_says_so(client, stand_ins, monkeypatch):
    async def down(*a, **k):
        raise llm.ModelsUnavailable("all down")
    monkeypatch.setattr(llm, "open_stream", down)
    ev = _events(client, {"message": "hi", "session": "u4:oracle"})
    assert ev[-1] == {"t": "error", "code": "models_down",
                      "message": "The oracle can't reach a model right now. Nothing was lost; try again in a moment."}


# ─── One system, by name (server/systems.py) ───

def test_a_lens_is_read_by_its_own_pipeline_without_the_last_route(client, stand_ins):
    seen, _ = stand_ins
    ev = _events(client, {"message": "Will I move this year?", "session": "u3:oracle", "birth": BIRTH, "system": "bphs",
                          "last_route": {"picks": ["western.aspects"]}})
    assert seen["system"] == "bphs" and seen["message"] == "Will I move this year?" and seen["last_route"] is None
    head = seen["payload"]["messages"][0]["content"]
    assert head.startswith("THE SYSTEM — they asked to be read through Vedic astrology alone")
    assert "THE MOMENT" not in head                                   # a yes-or-no question, but they asked for Vedic's answer
    assert ev[-1]["result"]["system"] == "bphs"
    assert all(x["group"] == "bphs" for x in ev[-1]["result"]["suggestions"])      # what to open next: from Vedic only


def test_a_whole_system_is_named_to_the_router_and_the_reply_reads_their_words(client, stand_ins):
    seen, _ = stand_ins
    ev = _events(client, {"message": "What is my path?", "session": "u4:oracle", "birth": BIRTH, "system": "kabbalah"})
    assert seen["system"] == "plutto" and seen["message"] == "Read this only through Kabbalah (kabbalah), nothing else: What is my path?"
    assert seen["payload"]["messages"][-1] == {"role": "user", "content": "What is my path?"}
    assert "through Kabbalah alone" in seen["payload"]["messages"][0]["content"] and ev[-1]["result"]["system"] == "kabbalah"


def test_a_named_draw_is_laid_when_the_router_lays_another(client, stand_ins):
    seen, _ = stand_ins                                               # the stand-in pipeline always lays tarot
    ev = _events(client, {"message": "Should I stay?", "session": "u5:oracle", "system": "iching"})
    assert seen["message"].startswith("Draw I Ching for me (iching)")
    assert ev[-1]["result"]["cast"]["deck"] == "iching"
    assert seen["payload"]["messages"][0]["content"].startswith("THE SYSTEM — they asked for I Ching")


def test_the_shells_by_name_throw_even_over_a_draw(client, stand_ins):
    seen, _ = stand_ins
    ev = _events(client, {"message": "What should I do?", "session": "u6:oracle", "system": "shells"})
    r = ev[-1]["result"]
    assert r["cast"]["deck"] == "shells" and len(r["shells"]) == 16 and r["system"] == "shells"
    assert "THE THROW" in seen["payload"]["messages"][0]["content"]


def test_an_unknown_system_is_refused_at_the_door(client, stand_ins):
    raw, headers = signed("/v1/answer", {"message": "hi", "session": "u7:oracle", "system": "kalabbah"})
    r = client.post("/v1/answer", content=raw, headers=headers)
    assert r.status_code == 400 and "unknown system" in r.text


def test_every_system_has_a_label_and_a_kind():
    from server.systems import known
    k = known()
    assert k["chinese"] == {"kind": "lens", "label": "BaZi"} and k["kabbalah"] == {"kind": "whole", "label": "Kabbalah"}
    assert k["tarot"]["kind"] == "draw" and k["shells"]["kind"] == "shells" and len(k) > 100
    assert all(v["label"] and "|" not in v["label"] and "(birth" not in v["label"] for v in k.values())
