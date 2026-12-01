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

from app.watch import HEADS, FRAMES, SOUND_FILL, frame_features, image_embed, sound_features, text_embed
from app.fit import train_head

ALPHAS = (100.0, 300.0, 1000.0, 3000.0, 10000.0, 30000.0, 100000.0)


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
    A = np.stack([sound_features(st[i][0], st[i][1], st[i][2], st[i][3], SOUND_FILL) for i in ids])
    X = np.hstack([V, T, A]).astype(np.float64)

    h = train_head(X, y, ALPHAS)
    out = {
        "version": "engagement-v1",
        "about": "Engagement from CLIP ViT-B/32 on 8 frames (mean, spread, opening frame, pace), all-MiniLM-L6-v2 on the title and caption, "
                 "and length, loudness and silence. Ridge. Where it was trained: docs/watch-check.md.",
        "videos": len(ids), **h,
    }
    HEADS.mkdir(exist_ok=True)
    (HEADS / "engagement.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(json.dumps({k: v for k, v in out.items() if k not in ("mean", "scale", "coef", "quantiles")}), f"{time.time() - t0:.0f}s")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
