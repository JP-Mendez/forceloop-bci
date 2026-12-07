"""Fit an offline ridge decoder on the public labeled MC_Maze_Small NWB asset."""

import argparse
import hashlib
import json
from pathlib import Path

import h5py
import numpy as np


ASSET_ID = "7821971e-c6a4-4568-8773-1bfa205c13f8"
ASSET_SHA256 = "dcaf3a524e2b2f65f163ee3b07789b8474bdfc6ca66098bc542ab93dff489884"
DATASET_DOI = "10.48324/dandi.000140/0.220113.0408"
BIN_SECONDS = 0.05
WINDOWS = 16
ALPHA = 20.0


def read_trials(path):
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != ASSET_SHA256:
        raise ValueError("Use the exact labeled NWB asset described in data/README.md.")

    with h5py.File(path, "r") as nwb:
        trials = nwb["intervals/trials"]
        identifiers = trials["id"][:]
        split = trials["split"].asstr()[:]
        onset = trials["move_onset_time"][:]
        ends = trials["stop_time"][:]
        edges = onset[:, None] + np.arange(WINDOWS + 1) * BIN_SECONDS
        if np.any(edges[:, -1] > ends) or np.any(edges[:-1, -1] > edges[1:, 0]):
            raise ValueError("The decoding windows must stay within distinct reaches.")

        units = nwb["units"]
        keep = ~units["heldout"][:]
        unit_ids = units["id"][:][keep]
        # NWB stores the unit spike trains as one concatenated array and exclusive end indices.
        spikes = units["spike_times"][:]
        offsets = np.r_[0, units["spike_times_index"][:]]
        counts = np.stack(
            [
                np.diff(np.searchsorted(spikes[offsets[i]:offsets[i + 1]], edges), axis=1)
                for i in np.flatnonzero(keep)
            ],
            axis=-1,
        )

        series = nwb["processing/behavior/hand_vel"]
        samples = series["data"]
        velocity = samples[:] * samples.attrs["conversion"] + samples.attrs.get("offset", 0.0)
        frame_offsets = np.searchsorted(series["timestamps"][:], edges)
        averages = [
            [velocity[a:b].mean(axis=0) for a, b in zip(indices[:-1], indices[1:])]
            for indices in frame_offsets
        ]
        return identifiers, split, unit_ids, counts, np.asarray(averages)


def fit_ridge(features, targets):
    mean = features.mean(axis=0)
    scale = features.std(axis=0)
    scale[scale == 0] = 1
    standardized = (features - mean) / scale
    intercept = targets.mean(axis=0)
    gram = standardized.T @ standardized + ALPHA * np.eye(features.shape[1])
    weights = np.linalg.solve(gram, standardized.T @ (targets - intercept))
    return mean, scale, intercept, weights


def evaluate(actual, prediction):
    error = actual - prediction
    total_variation = ((actual - actual.mean(axis=0)) ** 2).sum()
    return {
        "r2": float(1 - (error ** 2).sum() / total_variation),
        "rmse": float(np.sqrt((error ** 2).sum(axis=1).mean())),
        "meanVelocityError": float(np.linalg.norm(error, axis=1).mean()),
    }


def prepare(nwb_path, output):
    ids, split, unit_ids, counts, velocity = read_trials(nwb_path)
    training = split == "train"
    evaluation = split == "val"
    if (training.sum(), evaluation.sum()) != (75, 25) or not np.isfinite(velocity).all():
        raise ValueError("Unexpected split or invalid hand velocity.")

    train_x = counts[training].reshape(-1, len(unit_ids))
    train_y = velocity[training].reshape(-1, 2)
    mean, scale, intercept, weights = fit_ridge(train_x, train_y)
    test_y = velocity[evaluation].reshape(-1, 2)
    test_x = (counts[evaluation].reshape(-1, len(unit_ids)) - mean) / scale
    scores = evaluate(test_y, test_x @ weights + intercept)
    baseline = evaluate(test_y, np.broadcast_to(intercept, test_y.shape))
    model = {
        "mean": mean.round(10).tolist(), "scale": scale.round(10).tolist(),
        "intercept": intercept.round(10).tolist(), "weights": weights.round(10).tolist(),
        "topUnits": np.argsort(-np.linalg.norm(weights, axis=1), kind="stable")[:16].tolist(),
    }
    artifact = {
        "source": {
            "archive": "DANDI 000140", "version": "0.220113.0408", "asset": ASSET_ID,
            "sha256": ASSET_SHA256, "doi": DATASET_DOI, "license": "CC-BY-4.0",
            "species": "Macaque", "subject": "Jenkins",
        },
        "binSeconds": BIN_SECONDS, "windowCount": WINDOWS, "alpha": ALPHA,
        "trainingIds": ids[training].tolist(), "unitIds": unit_ids.tolist(),
        "model": model, "referenceScores": {"all": scores, "baseline": baseline},
        "trials": [
            {"id": int(trial_id), "counts": trial_x.tolist(), "velocity": trial_y.round(8).tolist()}
            for trial_id, trial_x, trial_y in zip(ids[evaluation], counts[evaluation], velocity[evaluation])
        ],
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(artifact, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    print(f"Train: {training.sum()} reaches · evaluation: {evaluation.sum()} reaches · {len(unit_ids)} units")
    print(f"Decoder R²: {scores['r2']:.4f} · velocity RMSE: {scores['rmse']:.4f} m/s")
    print(f"Training-mean baseline R²: {baseline['r2']:.4f} · RMSE: {baseline['rmse']:.4f} m/s")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("nwb", type=Path)
    parser.add_argument("--output", type=Path, default=Path("data/mc-maze-small.json"))
    args = parser.parse_args()
    prepare(args.nwb, args.output)
