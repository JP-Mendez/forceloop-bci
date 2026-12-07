"""Compare deterministic controller trials paired by simulated object and seed."""

import argparse
import csv
from collections import defaultdict
from pathlib import Path
from statistics import median


FEEDBACK = ("position", "force", "delayed")


def pair_trials(path):
    pairs = defaultdict(dict)
    with path.open(newline="", encoding="utf-8") as stream:
        for row in csv.DictReader(stream):
            key = (row["block"], int(row["seed"]))
            feedback = row["feedback"]
            if feedback not in FEEDBACK or feedback in pairs[key]:
                raise ValueError(f"Unexpected or duplicate feedback at {key}")
            pairs[key][feedback] = row
    if not pairs or any(len(pair) != len(FEEDBACK) for pair in pairs.values()):
        raise ValueError("Expected all three feedback conditions for every block and seed.")
    return pairs


def summarize(pairs):
    by_block = defaultdict(list)
    for (block, _), pair in pairs.items():
        by_block[block].append(pair)
    for block, trials in by_block.items():
        print(f"{block}: {len(trials)} matched pairs")
        for feedback in FEEDBACK:
            rows = [trial[feedback] for trial in trials]
            times = [float(row["seconds"]) for row in rows if row["status"] == "success"]
            broken = sum(row["status"] == "broken" for row in rows)
            wait = f"{median(times):.2f} s" if times else "n/a"
            print(f"  {feedback:8s}  success {len(times):2d}/{len(rows)}  broken {broken:2d}  median success time {wait}")
        for feedback, baseline in (("force", "position"), ("delayed", "force")):
            change = sum(
                (pair[feedback]["status"] == "success") - (pair[baseline]["status"] == "success")
                for pair in trials
            )
            print(f"  Paired success difference ({feedback} vs {baseline}): {100 * change / len(trials):+.1f} pp")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_file", type=Path)
    summarize(pair_trials(parser.parse_args().csv_file))
