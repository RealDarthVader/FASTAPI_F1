"""Five-lap, same-set forecasts of pace loss relative to the field."""
from collections import defaultdict
import json
from functools import lru_cache
from pathlib import Path
from statistics import median

import numpy as np
import xgboost as xgb

from app.weather import FEATURES as WEATHER

MODEL = Path(__file__).with_name("degradation.ubj")
WEATHER_MODEL = MODEL.with_name("weather_degradation.ubj")
COMPOUNDS = ("SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET")
FEATURES = ["age", "lap", "stint_laps", "field_seconds", "recent_gap",
            "stint_gap", "recent_vs_stint", "trend", "spread", *COMPOUNDS]


@lru_cache(maxsize=2)
def validation(path=MODEL):
    return json.loads(path.with_suffix(".json").read_text())["compounds"]


def windows(stints, laps):
    """Build features from completed laps only. Future values are labels only."""
    times = defaultdict(dict)
    for row in laps:
        lap, seconds = row["lap_number"], row.get("lap_duration")
        if lap and lap > 1 and seconds and seconds > 0 and not row.get("is_pit_out_lap"):
            times[lap][row["driver_number"]] = seconds
    field = {n: median(group.values()) for n, group in times.items() if len(group) >= 5}

    for stint in stints:
        start, end = stint.get("lap_start"), stint.get("lap_end")
        compound, age = stint.get("compound"), stint.get("tyre_age_at_start")
        car = stint["driver_number"]
        if not start or not end or age is None or compound not in COMPOUNDS:
            continue
        gaps = {}
        for n in range(start + 1, end):
            if n not in field or car not in times[n]:
                continue
            delta = times[n][car] - field[n]
            if abs(delta) <= 0.05 * field[n]:
                gaps[n] = delta

        history = []
        for n, gap in gaps.items():
            history.append(gap)
            if n - 1 not in gaps or n - 2 not in gaps:
                continue
            recent = history[-3:]
            now, typical = median(recent), median(history)
            values = [age + n - start + 1, n, n - start + 1, field[n], now,
                      typical, now - typical, gap - recent[0], max(recent) - min(recent),
                      *(int(compound == c) for c in COMPOUNDS)]
            # Match three-lap medians centred five laps apart, never cross a set change.
            target = None
            if all(i in gaps for i in range(n + 1, n + 6)):
                target = median(gaps[i] for i in range(n + 3, n + 6)) - now
            yield (car, n), values, target


@lru_cache(maxsize=2)
def load_model(path=MODEL):
    booster = xgb.Booster(params={"nthread": 1})
    booster.load_model(path)
    if booster.feature_names != (FEATURES + WEATHER if path == WEATHER_MODEL else FEATURES):
        raise ValueError("Incompatible degradation model")
    return booster


def forecasts(stints, laps, weather=None):
    weather = weather or {}
    examples = list(windows(stints, laps))
    results = {}
    for path in (WEATHER_MODEL, MODEL):
        if path == WEATHER_MODEL and not weather:
            continue
        model = load_model(path)
        supported = model.attr("supported").split(",")
        batch = []
        for key, values, target in examples:
            if not any(values[FEATURES.index(c)] for c in supported):
                continue
            if path == WEATHER_MODEL:
                if key not in weather:
                    continue
                values = values + [weather[key][f] for f in WEATHER]
            batch.append((key, values, target))
        if not batch:
            continue
        matrix = np.asarray([values for _, values, _ in batch], dtype=np.float32)
        for (key, _, target), prediction in zip(batch, model.inplace_predict(matrix)):
            if key in results:
                results[key]["timing_only"] = round(float(prediction), 3)
                continue
            results[key] = dict(predicted=round(float(prediction), 3),
                                weather_aware=path == WEATHER_MODEL,
                                observed=None if target is None else round(target, 3))
    return results
