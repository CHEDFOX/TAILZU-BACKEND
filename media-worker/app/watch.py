"""THE WATCH CHECK, THE WORKER'S PART: HOW WELL A SHORT VIDEO WILL HOLD PEOPLE, AND WHAT A VIEWER'S ATTENTION DOES THROUGH IT.

Everything here runs on a CPU, in the job's child process, with no network (the models are baked into the image):

  read_watch(path, folder, s, words)   a video  -> its engagement score, eight frames' worth of evidence, and one picture for each
                                       3-second stretch (for the server to have described by a vision model)
  attention(captions)                  what each 3-second stretch shows, in words -> a viewer's attention through the video, 0-100

THE TWO MODELS (trained by media-worker/train/, their numbers in app/watch_models/*.json):

  ENGAGEMENT  CLIP ViT-B/32's image tower (quantised ONNX) reads eight frames spread through the video: what they show on average,
              how much that changes, the opening frame on its own (the hook), and how fast it moves from one to the next (its pace);
              all-MiniLM-L6-v2 reads its title and caption; ffmpeg measures how loud it is and how much of it is silent. A ridge
              regression on those predicts its ECR (engagement continuation rate), trained on real Snapchat Spotlight videos (SnapUGC,
              Li et al. ECCV 2024). The score is given as a percentile of the training videos' own predictions.
  ATTENTION   all-MiniLM-L6-v2 reads what a 3-second stretch shows; a ridge regression predicts the average response of the cortex
              that is most driven by video (the visual and attention areas), trained on fMRI of people watching 1,102 three-second
              clips (BOLD Moments, OpenNeuro ds005165, CC0). One value for each stretch, as a percentile of the training clips.

What these are and are not is said in docs/watch-check.md: a ranking of a creator's drafts and a curve that says where the eye
lets go, not a promise of views and not anyone's emotion.
"""
from __future__ import annotations

import base64
import io
import json
import math
import os
import re
import subprocess
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from .config import Settings
from .errors import WorkerError
from .video import probe
from .wordpiece import WordPiece

MODELS = Path(os.environ.get("WATCH_MODELS_DIR", "/opt/watch-models"))
HEADS = Path(__file__).with_name("watch_models")
FRAMES = 8
WINDOW_S = 3.0
WINDOWS_MAX = 30
# What stands in for a sound measure a video does not have (no sound track): the medians of the first training set. Fixed, so a
# video's features mean the same thing to every head, the shipped one and the ones the server trains from the app's own checks.
SOUND_FILL = [2.21615, -18.4, -0.7, 0.0]
FEATURES = 512 * 3 + 2 + 384 + 4
CLIP_MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
CLIP_STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)
_COMMON = ["-nostdin", "-hide_banner", "-protocol_whitelist", "file"]
# The same crop the training frames were made with (media-worker/train/fetch_snap.sh): fill 224 x 224, cut the middle.
CROP = "scale=224:224:force_original_aspect_ratio=increase,crop=224:224"


# ===================================================================== the encoders (loaded once per child, from the image)

def _session(path: Path):
    import onnxruntime as ort

    if not path.exists():
        raise WorkerError("failed", "The watch check's models are not installed on this worker.", 503)
    so = ort.SessionOptions()
    so.intra_op_num_threads = int(os.environ.get("OMP_NUM_THREADS", "2") or 2)
    return ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])


@lru_cache(maxsize=1)
def _clip():
    s = _session(MODELS / "clip-vit-base-patch32" / "vision_model_quantized.onnx")
    return s, s.get_inputs()[0].name


@lru_cache(maxsize=1)
def _minilm():
    s = _session(MODELS / "all-MiniLM-L6-v2" / "model_quantized.onnx")
    return s, {i.name for i in s.get_inputs()}, WordPiece(MODELS / "all-MiniLM-L6-v2" / "tokenizer.json", 128)


@lru_cache(maxsize=2)
def head(name: str) -> dict:
    return json.loads((HEADS / f"{name}.json").read_text())


def image_embed(images: list[Image.Image]) -> np.ndarray:
    """CLIP image embeddings, unit length: (n, 512). Each picture is taken as a 224 x 224 crop already."""
    sess, inp = _clip()
    a = np.stack([(np.asarray(im.convert("RGB").resize((224, 224)), np.float32) / 255 - CLIP_MEAN) / CLIP_STD for im in images]).transpose(0, 3, 1, 2)
    out = sess.run(None, {inp: a})
    e = out[0] if out[0].ndim == 2 else out[1]
    return (e / np.linalg.norm(e, axis=1, keepdims=True)).astype(np.float32)


def text_embed(texts: list[str]) -> np.ndarray:
    """all-MiniLM-L6-v2 sentence embeddings, mean-pooled and unit length: (n, 384). An empty text is read as a space."""
    sess, names, wp = _minilm()
    out = []
    for i in range(0, len(texts), 32):
        enc = [wp.encode(t or " ") for t in texts[i:i + 32]]
        n = max(len(e) for e in enc)
        ids = np.zeros((len(enc), n), np.int64)
        mask = np.zeros((len(enc), n), np.int64)
        for k, e in enumerate(enc):
            ids[k, :len(e)] = e
            mask[k, :len(e)] = 1
        feed = {"input_ids": ids, "attention_mask": mask}
        if "token_type_ids" in names:
            feed["token_type_ids"] = np.zeros_like(ids)
        h = sess.run(None, feed)[0]
        v = (h * mask[..., None]).sum(1) / mask.sum(1, keepdims=True)
        out.append(v / np.linalg.norm(v, axis=1, keepdims=True))
    return np.concatenate(out).astype(np.float32)


# ===================================================================== the features (the training scripts use these very functions)

def frame_features(emb: np.ndarray) -> np.ndarray:
    """Eight frames' embeddings -> what they show on average, how much that varies, the opening frame, and the pace (mean, most)."""
    pace = np.linalg.norm(np.diff(emb, axis=0), axis=1) if len(emb) > 1 else np.zeros(1, np.float32)
    return np.r_[emb.mean(0), emb.std(0), emb[0], [pace.mean(), pace.max()]].astype(np.float32)


def sound_features(duration: float, mean_db: float | None, max_db: float | None, silent_s: float | None, fill: list[float] = SOUND_FILL) -> np.ndarray:
    """Its length (log seconds), its loudness (mean and peak, dB) and the share of it that is silent; a missing value is the stand-in."""
    vals = [math.log1p(max(duration, 0.0)), mean_db, max_db, (silent_s / max(duration, 0.1)) if silent_s is not None else None]
    return np.array([v if v is not None and math.isfinite(v) else fill[k] for k, v in enumerate(vals)], np.float32)


def ridge(h: dict, x: np.ndarray) -> np.ndarray:
    """A trained head: standardise with the training mean and spread, then the linear model."""
    mu, sd, w = np.asarray(h["mean"], np.float32), np.asarray(h["scale"], np.float32), np.asarray(h["coef"], np.float32)
    return ((x - mu) / sd) @ w + float(h["intercept"])


def percentile(h: dict, v: float) -> int:
    """Where a prediction falls among the training set's own predictions, 0-100."""
    q = np.asarray(h["quantiles"], np.float32)        # 101 values: the 0th to the 100th percentile
    return int(round(float(np.interp(v, q, np.linspace(0, 100, len(q))))))


# ===================================================================== a video

def _run(cmd: list[str], timeout: int) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired:
        raise WorkerError("timeout", "That video took too long to read, so I stopped.", 504) from None


def _frame(path: Path, out: Path, t: float, vf: str) -> Image.Image | None:
    r = _run(["ffmpeg", *_COMMON, "-v", "error", "-ss", f"{t:.3f}", "-i", str(path), "-an", "-sn", "-dn", "-frames:v", "1", "-vf", vf, "-y", str(out)], 60)
    if r.returncode != 0 or not out.exists() or out.stat().st_size == 0:
        return None
    return Image.open(out)


THUMB = 200


def _thumb(im: Image.Image) -> str:
    """A small picture of the stretch for the filmstrip on its page: 200 on the long side, a few kilobytes."""
    t = im.convert("RGB")
    t.thumbnail((THUMB, THUMB))
    buf = io.BytesIO()
    t.save(buf, "JPEG", quality=70, optimize=True)
    return base64.b64encode(buf.getvalue()).decode()


def _loudness(path: Path) -> tuple[float | None, float | None, float | None]:
    """Mean and peak loudness (dB), and seconds of silence (below -45 dB for 0.4 s or more), as the training data was measured."""
    r = _run(["ffmpeg", *_COMMON, "-i", str(path), "-vn", "-af", "volumedetect", "-f", "null", "-"], 120)
    err = (r.stderr or b"").decode("utf-8", "replace")
    mean = re.search(r"mean_volume:\s*(-?[\d.]+)", err)
    peak = re.search(r"max_volume:\s*(-?[\d.]+)", err)
    r2 = _run(["ffmpeg", *_COMMON, "-i", str(path), "-vn", "-af", "silencedetect=n=-45dB:d=0.4", "-f", "null", "-"], 120)
    sil = sum(float(x) for x in re.findall(r"silence_duration:\s*([\d.]+)", (r2.stderr or b"").decode("utf-8", "replace")))
    return (float(mean.group(1)) if mean else None, float(peak.group(1)) if peak else None, sil)


def _windows(duration: float) -> list[tuple[float, float]]:
    """The video in 3-second stretches; a long one is sampled down to WINDOWS_MAX stretches spread evenly through it."""
    n = max(1, math.ceil(duration / WINDOW_S))
    starts = [i * WINDOW_S for i in range(n)]
    if n > WINDOWS_MAX:
        starts = [starts[round(k * (n - 1) / (WINDOWS_MAX - 1))] for k in range(WINDOWS_MAX)]
    return [(t, min(t + WINDOW_S, duration)) for t in starts]


def read_watch(path: Path, folder: Path, s: Settings, words: str = "") -> dict[str, Any]:
    info = probe(path, s)
    streams = info.get("streams", [])
    if not any(x.get("codec_type") == "video" for x in streams):
        raise WorkerError("unsupported", "That has no picture, so there is nothing to watch.")
    duration = float(info.get("format", {}).get("duration") or 0)
    if duration <= 0.3:
        raise WorkerError("corrupt", "That video is too short to read.")
    if duration > s.watch_seconds_max:
        raise WorkerError("too_long", f"That video is {round(duration)} seconds long; the watch check reads short videos, {s.watch_seconds_max} seconds at most.")

    # Eight frames from 6% to 94% of the way through, as the model was trained.
    frames = []
    for k in range(FRAMES):
        im = _frame(path, folder / f"e{k}.jpg", duration * (0.06 + 0.88 * k / (FRAMES - 1)), CROP)
        if im is not None:
            frames.append(im)
    if len(frames) < 2:
        raise WorkerError("corrupt", "I could not get pictures out of that video.")
    while len(frames) < FRAMES:
        frames.append(frames[-1])
    has_audio = any(x.get("codec_type") == "audio" for x in streams)
    # As the training videos were measured: no sound track is no loudness (the training median stands in) and nothing silent.
    mean_db, max_db, silent = _loudness(path) if has_audio else (None, None, 0.0)
    x = np.r_[frame_features(image_embed(frames)), text_embed([words.strip()])[0], sound_features(duration, mean_db, max_db, silent)].astype(np.float32)
    # The shipped head, when there is one; the server may have a better one of its own, trained from the app's checks, and applies that
    # to `features` itself (src/cinema/watch/learn.ts).
    h = head("engagement") if (HEADS / "engagement.json").exists() else None
    ecr = float(ridge(h, x)) if h else None

    # One picture from the middle of each 3-second stretch, 512 wide: what the server asks a vision model to describe.
    windows = []
    for k, (a, b) in enumerate(_windows(duration)):
        out = folder / f"w{k}.jpg"
        im = _frame(path, out, (a + b) / 2, "scale='min(512\\,iw)':-2")
        if im is None:
            continue
        windows.append({"start": round(a, 2), "end": round(b, 2), "jpeg": base64.b64encode(out.read_bytes()).decode(), "thumb": _thumb(im)})
    return {
        "duration": round(duration, 2),
        "engagement": {"ecr": round(min(max(ecr, 0.0), 1.0), 4), "percentile": percentile(h, ecr), "model": h["version"]} if h and ecr is not None else None,
        # The video's features as float16, base64: what the server keeps to train its own engagement head on later (and applies it to).
        "features": base64.b64encode(x.astype(np.float16).tobytes()).decode(),
        "sound": {"has_audio": has_audio, "mean_db": mean_db, "max_db": max_db, "silent_share": round(silent / duration, 3) if has_audio else None},
        "windows": windows,
        "notes": [] if has_audio else ["The video has no sound."],
    }


# ===================================================================== the server's own engagement head

TRAIN_MIN = 50
TRAIN_MAX = 20000


def train_engagement(body: dict) -> dict:
    """{"features": [what read_watch returned as `features`, ...], "y": [how each did, 0-1]} -> a head as fit.train_head makes it.

    The server sends the checks whose creators said how their video did (src/cinema/watch/learn.ts) and keeps the head it gets back,
    applying it itself to each new video's features. Nothing of a video but its features comes here, and nothing is kept.
    """
    from .fit import train_head

    feats, ys = body.get("features"), body.get("y")
    if not isinstance(feats, list) or not isinstance(ys, list) or len(feats) != len(ys) or not TRAIN_MIN <= len(ys) <= TRAIN_MAX:
        raise WorkerError("unsupported", f"Send between {TRAIN_MIN} and {TRAIN_MAX} features with as many results.", 400)
    try:
        X = np.stack([np.frombuffer(base64.b64decode(f), np.float16) for f in feats]).astype(np.float64)
        y = np.array([float(v) for v in ys], np.float64)
    except (ValueError, TypeError):
        raise WorkerError("unsupported", "The features could not be read.", 400) from None
    if X.shape[1] != FEATURES or not np.isfinite(X).all() or not np.isfinite(y).all():
        raise WorkerError("unsupported", f"Each video's features are {FEATURES} numbers.", 400)
    return train_head(X, y)


# ===================================================================== what a viewer's attention does

def attention(captions: list[list[str]]) -> dict[str, Any]:
    """For each stretch, the words that say what it shows (one or more lines) -> attention 0-100 by the brain model, per stretch."""
    if not captions or len(captions) > WINDOWS_MAX:
        raise WorkerError("unsupported", f"Send between 1 and {WINDOWS_MAX} stretches.", 400)
    h = head("attention")
    lines, owner = [], []
    for k, c in enumerate(captions):
        c = [str(t)[:400] for t in (c if isinstance(c, list) else [c]) if str(t).strip()][:5] or [" "]
        lines += c
        owner += [k] * len(c)
    emb = text_embed(lines)
    owner_a = np.array(owner)
    x = np.stack([emb[owner_a == k].mean(0) for k in range(len(captions))])
    raw = ridge(h, x)
    return {"curve": [percentile(h, float(v)) for v in raw], "raw": [round(float(v), 4) for v in raw], "model": h["version"]}
