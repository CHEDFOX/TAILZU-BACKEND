"""FITTING A WATCH-CHECK HEAD: A RIDGE REGRESSION, ITS PENALTY CHOSEN BY CROSS-VALIDATION, IN NUMPY ALONE (no scipy, no scikit-learn).

Used by the training scripts (media-worker/train/) and by POST /v1/train, through which the server retrains the engagement head from the
app's own checks (src/cinema/watch/learn.ts): their features, and how each video actually did as its creator reported it.

  train_head(X, y, alphas)   -> the head as JSON-able data: mean, scale, coef, intercept, the quantiles of its out-of-fold predictions
                                (what a new video's score is placed among), and how well it ranks videos it was not fitted on (cv_srocc)
"""
from __future__ import annotations

import numpy as np

ALPHAS = (10.0, 30.0, 100.0, 300.0, 1000.0, 3000.0, 10000.0, 30000.0, 100000.0)


def cc(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Pearson's r, column against column (a 1-d input is one column)."""
    a = np.asarray(a, np.float64)
    b = np.asarray(b, np.float64)
    a = a[:, None] if a.ndim == 1 else a
    b = b[:, None] if b.ndim == 1 else b
    assert a.shape == b.shape, (a.shape, b.shape)
    a, b = a - a.mean(0), b - b.mean(0)
    return (a * b).sum(0) / (np.sqrt((a * a).sum(0) * (b * b).sum(0)) + 1e-12)


def _ranks(v: np.ndarray) -> np.ndarray:
    order = np.argsort(v, kind="mergesort")
    r = np.empty(len(v), np.float64)
    r[order] = np.arange(len(v), dtype=np.float64)
    # ties share their average rank
    _, inv, counts = np.unique(v, return_inverse=True, return_counts=True)
    sums = np.bincount(inv, weights=r)
    return (sums / counts)[inv]


def spearman(a: np.ndarray, b: np.ndarray) -> float:
    return float(cc(_ranks(np.asarray(a)), _ranks(np.asarray(b)))[0])


def fit(X: np.ndarray, y: np.ndarray, alpha: float) -> dict:
    mu, sd = X.mean(0), X.std(0) + 1e-6
    Z = (X - mu) / sd
    w = np.linalg.solve(Z.T @ Z + alpha * np.eye(Z.shape[1]), Z.T @ (y - y.mean()))
    return {"mean": mu, "scale": sd, "coef": w, "intercept": float(y.mean())}


def predict(h: dict, X: np.ndarray) -> np.ndarray:
    return ((X - np.asarray(h["mean"])) / np.asarray(h["scale"])) @ np.asarray(h["coef"]) + float(h["intercept"])


def folds(n: int, k: int = 5, seed: int = 0) -> list[np.ndarray]:
    return np.array_split(np.random.default_rng(seed).permutation(n), k)


def out_of_fold(X: np.ndarray, y: np.ndarray, alpha: float, k: int = 5) -> np.ndarray:
    oof = np.zeros_like(y, dtype=np.float64)
    for f in folds(len(y), k):
        tr = np.setdiff1d(np.arange(len(y)), f)
        oof[f] = predict(fit(X[tr], y[tr], alpha), X[f])
    return oof


def train_head(X: np.ndarray, y: np.ndarray, alphas=ALPHAS) -> dict:
    X = np.asarray(X, np.float64)
    y = np.asarray(y, np.float64)
    best, ba, boof = -9.0, float(alphas[0]), None
    for a in alphas:
        oof = out_of_fold(X, y, a)
        s = spearman(oof, y)
        if s > best:
            best, ba, boof = s, float(a), oof
    h = fit(X, y, ba)
    return {
        "alpha": ba, "cv_srocc": round(best, 3), "cv_plcc": round(float(cc(boof, y)[0]), 3), "n": int(len(y)),
        "mean": [round(float(v), 6) for v in h["mean"]], "scale": [round(float(v), 6) for v in h["scale"]],
        "coef": [round(float(v), 7) for v in h["coef"]], "intercept": round(h["intercept"], 6),
        "quantiles": [round(float(v), 5) for v in np.quantile(boof, np.linspace(0, 1, 101))],
    }
