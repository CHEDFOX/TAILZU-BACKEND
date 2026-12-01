"""The watch check (app/watch.py, app/wordpiece.py): the tokeniser, the arithmetic of the two heads, the shipped heads themselves, and, where
the encoders are installed (the image has them at /opt/watch-models; WATCH_MODELS_DIR elsewhere), the two endpoints end to end."""
import base64
import json

import numpy as np
import pytest

from conftest import HAS_FFMPEG, make_video
from app import watch
from app.wordpiece import WordPiece

HAVE_MODELS = (watch.MODELS / "all-MiniLM-L6-v2" / "tokenizer.json").exists() and (watch.MODELS / "clip-vit-base-patch32" / "vision_model_quantized.onnx").exists()
needs_models = pytest.mark.skipif(not (HAVE_MODELS and HAS_FFMPEG), reason="the watch check's encoders (or ffmpeg) are not installed here")


# ------------------------------------------------------------------ the tokeniser, on a vocabulary made here

@pytest.fixture
def tiny(tmp_path):
    vocab = {t: i for i, t in enumerate(["[PAD]", "[UNK]", "[CLS]", "[SEP]", "un", "##aff", "##able", "aff", "cafe", "!", ",", "東", "京", "a", "##a"])}
    p = tmp_path / "tokenizer.json"
    p.write_text(json.dumps({"model": {"vocab": vocab, "unk_token": "[UNK]", "continuing_subword_prefix": "##", "max_input_chars_per_word": 100}}))
    return WordPiece(p, max_len=8), vocab


def test_the_longest_pieces_win(tiny):
    wp, v = tiny
    assert wp.encode("unaffable") == [v["[CLS]"], v["un"], v["##aff"], v["##able"], v["[SEP]"]]


def test_case_accents_and_punctuation(tiny):
    wp, v = tiny
    assert wp.encode("CAFÉ, Café!") == [v["[CLS]"], v["cafe"], v[","], v["cafe"], v["!"], v["[SEP]"]]


def test_cjk_is_one_character_a_word_and_an_unknown_word_is_unk(tiny):
    wp, v = tiny
    assert wp.encode("東京 zebra") == [v["[CLS]"], v["東"], v["京"], v["[UNK]"], v["[SEP]"]]


def test_cut_to_the_longest_input(tiny):
    wp, v = tiny
    ids = wp.encode("a " * 50)
    assert len(ids) == 8 and ids[0] == v["[CLS]"] and ids[-1] == v["[SEP]"]


@pytest.mark.skipif(not HAVE_MODELS, reason="the sentence model's tokenizer.json is not installed here")
def test_the_real_vocabulary_gives_what_the_tokenizers_package_gives():
    wp = WordPiece(watch.MODELS / "all-MiniLM-L6-v2" / "tokenizer.json")
    assert wp.encode("Hello, world!") == [101, 7592, 1010, 2088, 999, 102]
    assert wp.encode("A man is unaffable.") == [101, 1037, 2158, 2003, 14477, 20961, 3468, 1012, 102]
    assert wp.encode("Café — naïve 東京") == [101, 7668, 1517, 15743, 1879, 1755, 102]


# ------------------------------------------------------------------ the arithmetic

def test_frame_features_are_mean_spread_opening_frame_and_pace():
    e = np.eye(4, 512, dtype=np.float32)          # four frames, each a different direction
    f = watch.frame_features(e)
    assert f.shape == (512 * 3 + 2,)
    assert np.allclose(f[:512], e.mean(0)) and np.allclose(f[1024:1536], e[0])
    assert np.isclose(f[-2], np.sqrt(2)) and np.isclose(f[-1], np.sqrt(2))
    still = watch.frame_features(np.tile(e[:1], (8, 1)))
    assert still[-2] == 0 and still[-1] == 0 and np.allclose(still[512:1024], 0)


def test_missing_sound_is_the_training_median():
    h = [1.0, -20.0, -3.0, 0.1]
    s = watch.sound_features(10.0, None, None, 2.0, h)
    assert np.allclose(s, [np.log1p(10), -20, -3, 0.2])
    assert np.allclose(watch.sound_features(10.0, -30.0, -1.0, None, h), [np.log1p(10), -30, -1, 0.1])


def test_ridge_and_percentile():
    h = {"mean": [1.0, 2.0], "scale": [2.0, 4.0], "coef": [1.0, -1.0], "intercept": 0.5, "quantiles": list(np.linspace(-1, 1, 101))}
    assert np.isclose(watch.ridge(h, np.array([3.0, 6.0])), 0.5 + 1 - 1)
    assert watch.percentile(h, 0.0) == 50 and watch.percentile(h, -5) == 0 and watch.percentile(h, 5) == 100


def test_stretches_cover_the_video_and_a_long_one_is_sampled():
    w = watch._windows(10.0)
    assert w == [(0.0, 3.0), (3.0, 6.0), (6.0, 9.0), (9.0, 10.0)]
    long = watch._windows(175.0)
    assert len(long) == watch.WINDOWS_MAX and long[0][0] == 0 and long[-1][1] == 175.0
    assert [a for a, _ in long] == sorted(a for a, _ in long)


# ------------------------------------------------------------------ the shipped heads

@pytest.mark.parametrize("name,width", [("attention", 384), ("engagement", 512 * 3 + 2 + 384 + 4)])
def test_the_shipped_heads_fit_their_features(name, width):
    h = watch.head(name)
    assert len(h["mean"]) == len(h["scale"]) == len(h["coef"]) == width
    assert all(s > 0 for s in h["scale"])
    q = h["quantiles"]
    assert len(q) == 101 and q == sorted(q)
    assert h["version"].startswith(name)
    if name == "engagement":
        assert len(watch.SOUND_FILL) == 4 and watch.FEATURES == width


# ------------------------------------------------------------------ the endpoints, end to end

def test_attention_needs_captions(client):
    assert client.post("/v1/attention", b"not json").status_code == 400
    assert client.post("/v1/attention", json.dumps({"captions": "x"}).encode()).status_code == 400


@needs_models
def test_a_short_video_is_scored_and_cut_into_stretches(client, tmp_path):
    r = client.post("/v1/watch?words=three%20colours", make_video(tmp_path, seconds=6))
    assert r.status_code == 200, r.text
    b = r.json()
    assert 5 <= b["duration"] <= 7
    assert 0 <= b["engagement"]["percentile"] <= 100 and 0 <= b["engagement"]["ecr"] <= 1
    assert [(w["start"], w["end"]) for w in b["windows"]] == [(0.0, 3.0), (3.0, b["duration"])]
    assert all(base64.b64decode(w["jpeg"])[:3] == b"\xff\xd8\xff" for w in b["windows"])
    assert all(base64.b64decode(w["thumb"])[:3] == b"\xff\xd8\xff" and len(base64.b64decode(w["thumb"])) < 20_000 for w in b["windows"])
    assert b["sound"]["has_audio"] is True


@needs_models
def test_attention_follows_what_is_shown(client):
    caps = [["a dark empty room, nothing moves"], ["a man sprints and leaps across a rooftop gap while a crowd cheers"], ["a blank grey wall"]]
    r = client.post("/v1/attention", json.dumps({"captions": caps}).encode())
    assert r.status_code == 200, r.text
    b = r.json()
    assert len(b["curve"]) == 3 and all(0 <= v <= 100 for v in b["curve"])
    assert b["curve"][1] > b["curve"][0] and b["curve"][1] > b["curve"][2]


@needs_models
def test_too_long_for_the_watch_check(client, tmp_path, monkeypatch):
    import subprocess

    out = tmp_path / "long.mp4"
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64:r=1:d=200", "-c:v", "mpeg4", "-y", str(out)], check=True)
    r = client.post("/v1/watch", out.read_bytes())
    assert r.status_code == 422 and r.json()["code"] == "too_long"


# ------------------------------------------------------------------ retraining from the app's own checks

def _feats(n, rng):
    X = rng.normal(size=(n, watch.FEATURES)).astype(np.float16)
    return X, [base64.b64encode(r.tobytes()).decode() for r in X]


def test_the_server_can_retrain_the_engagement_head_from_its_own_checks(client):
    rng = np.random.default_rng(0)
    X, feats = _feats(300, rng)
    y = (X.astype(np.float64) @ rng.normal(size=watch.FEATURES) * 0.01 + 0.5).tolist()      # results the features explain
    r = client.post("/v1/train", json.dumps({"features": feats, "y": y}).encode())
    assert r.status_code == 200, r.text
    h = r.json()
    assert h["n"] == 300 and len(h["coef"]) == watch.FEATURES and len(h["quantiles"]) == 101
    assert h["cv_srocc"] > 0.2      # 300 videos for 1,926 features: some skill, not much; the server only switches to a head that earns it


def test_retraining_refuses_too_few_or_misshapen_features(client):
    rng = np.random.default_rng(1)
    _, feats = _feats(10, rng)
    assert client.post("/v1/train", json.dumps({"features": feats, "y": [0.5] * 10}).encode()).status_code in (400, 422)
    bad = [base64.b64encode(np.zeros(7, np.float16).tobytes()).decode()] * 60
    assert client.post("/v1/train", json.dumps({"features": bad, "y": [0.5] * 60}).encode()).status_code in (400, 422)


def test_spearman_handles_ties():
    from app.fit import spearman

    assert spearman(np.array([1, 2, 3, 4]), np.array([10, 20, 30, 40])) == pytest.approx(1.0)
    assert spearman(np.array([1, 1, 2, 2]), np.array([1, 1, 2, 2])) == pytest.approx(1.0)
