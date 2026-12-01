"""TRAINS THE WATCH CHECK'S ATTENTION HEAD (app/watch_models/attention.json) from BOLD Moments.

    WATCH_MODELS_DIR=<the encoders> python -m train.attention <bold-moments folder>

BOLD Moments (Lahner et al., Nature Communications 2024; OpenNeuro ds005165, CC0): fMRI of ten people watching 1,102 three-second clips,
each clip described in words by five people. The folder holds, as the dataset gives them:
  sub-01_train.pkl, sub-01_test.pkl, sub-02_...  the response of each of 91,282 brain points to each clip (prepared GLM betas, pickles)
  annotations.json                               the five human descriptions of each clip ("0001".."1102", text_descriptions)
  llm_frame_annotations.json                     one machine caption of each ("GIT-git-large-coco"), so the head also knows plainer words

WHAT IS PREDICTED: for each person, the 5,000 points of the cortex that answer video most reliably (the same clip twice gives the same
response, measured on the training clips only); their average response to a clip, z-scored per person; then averaged over the people.
That is "how much a clip drives the seeing-and-attending brain". Emotion and reward regions (amygdala, striatum) were tried and could not be
predicted from words (docs/watch-check.md), so they are not here.

INPUT: the mean all-MiniLM-L6-v2 embedding of the words that say what a clip shows (app/watch.text_embed). A ridge regression; its penalty
chosen by 5-fold cross-validation on the training clips; scored once on the 102 test clips; then fitted on all 1,102 for the shipped head.

The pickles are loaded with an unpickler that can only build numpy arrays: a pickle can run code, and this one is downloaded.
"""
from __future__ import annotations

import json
import pickle
import sys
import time
from pathlib import Path

import numpy as np

from app.watch import HEADS, text_embed

SUBJECTS = ["01", "02"]
CORTEX = 29696 + 29716
TOP = 5000
ALPHAS = [1, 3, 10, 30, 100, 300, 1000, 3000]
_ALLOWED = {("numpy.core.numeric", "_frombuffer"), ("numpy._core.numeric", "_frombuffer"), ("numpy", "dtype")}


class _Arrays(pickle.Unpickler):
    def find_class(self, module, name):
        if (module, name) not in _ALLOWED:
            raise pickle.UnpicklingError(f"refused {module}.{name}")
        import importlib

        return getattr(importlib.import_module("numpy._core.numeric" if module.startswith("numpy.core") else module), name)


def _load(p: Path):
    with p.open("rb") as f:
        return _Arrays(f).load()


def _cc(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    a = np.atleast_2d(np.asarray(a, np.float64).T).T
    b = np.atleast_2d(np.asarray(b, np.float64).T).T
    assert a.shape == b.shape, (a.shape, b.shape)
    a, b = a - a.mean(0), b - b.mean(0)
    return (a * b).sum(0) / (np.sqrt((a * a).sum(0) * (b * b).sum(0)) + 1e-12)


def target(folder: Path) -> tuple[dict[int, float], list[int], list[int]]:
    per = []
    for sub in SUBJECTS:
        ytr, ids_tr = _load(folder / f"sub-{sub}_train.pkl")
        yte, ids_te = _load(folder / f"sub-{sub}_test.pkl")
        ytr, yte = np.nan_to_num(ytr.astype(np.float32)), np.nan_to_num(yte.astype(np.float32))
        rel = np.nan_to_num(_cc(ytr[:, 0, :CORTEX], ytr[:, 1:, :CORTEX].mean(1)), nan=-1)
        top = np.argsort(-rel)[:TOP]
        m = {int(v.replace("vid", "")): float(x) for v, x in zip(list(ids_tr) + list(ids_te), np.r_[ytr.mean(1)[:, top].mean(1), yte.mean(1)[:, top].mean(1)])}
        vals = np.array(list(m.values()))
        per.append({k: (v - vals.mean()) / vals.std() for k, v in m.items()})
        tr_n, te_n = [int(v.replace("vid", "")) for v in ids_tr], [int(v.replace("vid", "")) for v in ids_te]
        del ytr, yte
    return {k: float(np.mean([p[k] for p in per])) for k in per[0]}, tr_n, te_n


def fit(X: np.ndarray, y: np.ndarray, alpha: float) -> dict:
    mu, sd = X.mean(0), X.std(0) + 1e-6
    Z = (X - mu) / sd
    w = np.linalg.solve(Z.T @ Z + alpha * np.eye(Z.shape[1]), Z.T @ (y - y.mean()))
    return {"mean": mu, "scale": sd, "coef": w, "intercept": float(y.mean())}


def predict(h: dict, X: np.ndarray) -> np.ndarray:
    return ((X - h["mean"]) / h["scale"]) @ h["coef"] + h["intercept"]


def choose_alpha(X: np.ndarray, y: np.ndarray) -> float:
    rng = np.random.default_rng(0)
    folds = np.array_split(rng.permutation(len(y)), 5)
    best, ba = -9.0, ALPHAS[0]
    for a in ALPHAS:
        oof = np.zeros_like(y)
        for f in folds:
            tr = np.setdiff1d(np.arange(len(y)), f)
            oof[f] = predict(fit(X[tr], y[tr], a), X[f])
        s = float(_cc(oof, y)[0])
        if s > best:
            best, ba = s, a
    return ba


def main(folder: Path) -> None:
    t0 = time.time()
    y_of, tr_n, te_n = target(folder)
    ann = json.loads((folder / "annotations.json").read_text())
    ai = json.loads((folder / "llm_frame_annotations.json").read_text())
    clips = sorted(y_of)
    lines, owner = [], []
    for k, i in enumerate(clips):
        words = [t for t in ann[f"{i:04d}"]["text_descriptions"] if t.strip()] + [t for t in ai[f"{i:04d}"]["GIT-git-large-coco"] if t.strip()]
        lines += words
        owner += [k] * len(words)
    E = text_embed(lines)
    owner_a = np.array(owner)
    X = np.stack([E[owner_a == k].mean(0) for k in range(len(clips))]).astype(np.float64)
    y = np.array([y_of[i] for i in clips])
    pos = {c: k for k, c in enumerate(clips)}
    tr, te = np.array([pos[i] for i in tr_n]), np.array([pos[i] for i in te_n])
    a = choose_alpha(X[tr], y[tr])
    r_test = float(_cc(predict(fit(X[tr], y[tr], a), X[te]), y[te])[0])
    a_all = choose_alpha(X, y)
    h = fit(X, y, a_all)
    q = np.quantile(predict(h, X), np.linspace(0, 1, 101))
    out = {
        "version": f"attention-bold-{len(clips)}",
        "about": "BOLD Moments (OpenNeuro ds005165, CC0), subjects " + ", ".join(SUBJECTS) + f": mean z-scored response of each person's {TOP} most "
                 "video-reliable cortex points, from the mean all-MiniLM-L6-v2 embedding of what a 3-second clip shows. Ridge.",
        "alpha": a_all, "test_r": round(r_test, 3), "test_clips": len(te), "train_clips": len(tr),
        "mean": [round(float(v), 6) for v in h["mean"]], "scale": [round(float(v), 6) for v in h["scale"]],
        "coef": [round(float(v), 7) for v in h["coef"]], "intercept": round(h["intercept"], 6),
        "quantiles": [round(float(v), 5) for v in q],
    }
    HEADS.mkdir(exist_ok=True)
    (HEADS / "attention.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(json.dumps({k: v for k, v in out.items() if k not in ("mean", "scale", "coef", "quantiles")}), f"{time.time() - t0:.0f}s")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
