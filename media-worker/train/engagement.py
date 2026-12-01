"""TRAINS THE WATCH CHECK'S ENGAGEMENT HEAD (app/watch_models/engagement.json) from SnapUGC.

    WATCH_MODELS_DIR=<the encoders> python -m train.engagement <snapugc folder>

SnapUGC (Li et al., "Delving Deep into Engagement Prediction of Short Videos", ECCV 2024; the VQualA 2025 engagement challenge): Snapchat
Spotlight videos, each with its title, its caption and its ECR, the engagement continuation rate (the share of viewers who kept watching past the
first seconds). The folder holds:
  snap_train.csv          the dataset's list: Id, Title, Description, Download_link, ECR
  status.txt              one line per video fetched by fetch_snap.sh: "<id> ok <seconds> <mean dB> <peak dB> <silent seconds>"
  frames/<id>/f0..f7.jpg  its eight frames, from 6% to 94% of the way through, cut to 224 x 224 (fetch_snap.sh)

The features are app/watch.py's own (frame_features, text_embed, sound_features), so what is learned here is what the worker computes. A ridge
regression; its penalty chosen by 5-fold cross-validation; the shipped percentiles are of the out-of-fold predictions (what a new video's
score is compared with).

LICENCE: the dataset's terms for training a model that ships are not clear (docs/watch-check.md). The server keeps the engagement score
switched off (WATCH_ENGAGEMENT) until that is settled.
"""
from __future__ import annotations

import csv
import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

from app.watch import HEADS, FRAMES, frame_features, image_embed, sound_features, text_embed
from train.attention import _cc, fit, predict

ALPHAS = [100, 300, 1000, 3000, 10000, 30000, 100000]


def _num(x: str) -> float | None:
    try:
        v = float(x)
        return v if np.isfinite(v) else None
    except ValueError:
        return None


def main(folder: Path) -> None:
    t0 = time.time()
    st = {}
    for line in (folder / "status.txt").read_text().splitlines():
        p = line.split()
        if len(p) >= 6 and p[1] == "ok" and all((folder / "frames" / p[0] / f"f{k}.jpg").exists() for k in range(FRAMES)):
            st[p[0]] = (float(p[2]), _num(p[3]), _num(p[4]), _num(p[5]))
    meta = {r["Id"]: r for r in csv.DictReader((folder / "snap_train.csv").open(encoding="utf-8", errors="replace")) if r["Id"] in st}
    ids = sorted(meta)
    y = np.array([float(meta[i]["ECR"]) for i in ids])
    print("videos", len(ids), flush=True)

    V = np.stack([frame_features(image_embed([Image.open(folder / "frames" / i / f"f{k}.jpg") for k in range(FRAMES)])) for i in ids])
    T = text_embed([(meta[i]["Title"] + " | " + meta[i]["Description"]).strip(" |") for i in ids])
    raw = np.array([[np.log1p(st[i][0]), st[i][1], st[i][2], (st[i][3] / max(st[i][0], 0.1)) if st[i][3] is not None else None] for i in ids], dtype=float)
    fill = [float(np.nanmedian(raw[:, k])) for k in range(4)]
    A = np.stack([sound_features(st[i][0], st[i][1], st[i][2], st[i][3], {"sound_fill": fill}) for i in ids])
    X = np.hstack([V, T, A]).astype(np.float64)

    rng = np.random.default_rng(0)
    folds = np.array_split(rng.permutation(len(y)), 5)
    best, ba, boof = -9.0, None, None
    for a in ALPHAS:
        oof = np.zeros_like(y)
        for f in folds:
            tr = np.setdiff1d(np.arange(len(y)), f)
            oof[f] = predict(fit(X[tr], y[tr], a), X[f])
        from scipy.stats import spearmanr

        s = float(spearmanr(oof, y)[0])
        print("alpha", a, "SROCC", round(s, 3), flush=True)
        if s > best:
            best, ba, boof = s, a, oof
    h = fit(X, y, ba)
    out = {
        "version": f"engagement-snapugc-{len(ids)}",
        "about": "SnapUGC (ECCV 2024) ECR from CLIP ViT-B/32 on 8 frames (mean, spread, opening frame, pace), all-MiniLM-L6-v2 on title and "
                 "caption, and length, loudness and silence. Ridge.",
        "alpha": ba, "cv_srocc": round(best, 3), "cv_plcc": round(float(_cc(boof, y)[0]), 3), "videos": len(ids),
        "sound_fill": [round(v, 5) for v in fill],
        "mean": [round(float(v), 6) for v in h["mean"]], "scale": [round(float(v), 6) for v in h["scale"]],
        "coef": [round(float(v), 7) for v in h["coef"]], "intercept": round(h["intercept"], 6),
        "quantiles": [round(float(v), 5) for v in np.quantile(boof, np.linspace(0, 1, 101))],
    }
    HEADS.mkdir(exist_ok=True)
    (HEADS / "engagement.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(json.dumps({k: v for k, v in out.items() if k not in ("mean", "scale", "coef", "quantiles")}), f"{time.time() - t0:.0f}s")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
