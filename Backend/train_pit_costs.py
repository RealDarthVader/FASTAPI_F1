"""Fit tyre age costs using only the 2023 OpenF1 archive."""
import json
from collections import defaultdict
from pathlib import Path

import numpy as np

from app.routers.strategy import training_rows
from download_training import cached, races

COMPOUNDS = ("SOFT", "MEDIUM", "HARD", "INTERMEDIATE")


def fit():
    samples = defaultdict(list)
    for race in races(2023):
        key = race["session_key"]
        sets = {}
        for s in cached("stints", session_key=key):
            start, end = s.get("lap_start"), s.get("lap_end")
            age = s.get("tyre_age_at_start")
            if not start or not end or age is None:
                continue
            for lap in range(start + 1, end):
                sets[s["driver_number"], lap] = (s["compound"], age + lap - start, False)
        for compound, rows in training_rows(cached("laps", session_key=key), sets).items():
            if compound in COMPOUNDS:
                for _, age, car, gap in rows:
                    samples[key, car, compound == "INTERMEDIATE"].append((compound, age, gap))

    # Remove each driver's race-specific pace before fitting compound offsets
    # and slopes. Wet and dry times are never compared against each other.
    blocks = []
    for group in samples.values():
        if len(group) < 5:
            continue
        block = []
        for compound, age, gap in group:
            flags = [int(compound == c) for c in COMPOUNDS]
            block.append(flags + [age * f for f in flags] + [gap])
        array = np.array(block)
        blocks.append(array - array.mean(axis=0))
    data = np.vstack(blocks)
    x, y = data[:, :-1], data[:, -1]
    weights = np.ones(len(y))
    for _ in range(10):
        beta = np.linalg.lstsq(x * weights[:, None], y * weights, rcond=None)[0]
        weights = np.sqrt(0.6 / np.maximum(0.6, abs(y - x @ beta)))

    result = {}
    for i, compound in enumerate(COMPOUNDS):
        ages = [age for group in samples.values() for c, age, _ in group if c == compound]
        result[compound] = dict(offset=round(float(beta[i]), 5),
                                slope=round(float(beta[i + len(COMPOUNDS)]), 5),
                                samples=len(ages), max_age=max(ages))
    return result


if __name__ == "__main__":
    path = Path(__file__).parent / "app" / "pit_costs.json"
    path.write_text(json.dumps(fit(), indent=2) + "\n")
