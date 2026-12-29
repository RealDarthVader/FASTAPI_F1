"""Match OpenF1 observations to each car's completed laps."""
from bisect import bisect_right
from datetime import datetime
from math import isfinite

FEATURES = ["rainfall", "track_temperature", "humidity", "rain_fraction_10m"]


def timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.timestamp() if dt.tzinfo else None
    except ValueError:
        return None


def conditions(laps, observations):
    readings = {}
    for row in observations:
        if not isinstance(row, dict):
            continue
        time = timestamp(row.get("date"))
        rain, temp, humidity = (row.get(k) for k in FEATURES[:3])
        if time is None or rain not in (0, 1):
            continue
        if not all(isinstance(x, (int, float)) and isfinite(x) for x in (temp, humidity)):
            continue
        if 0 <= humidity <= 100:
            readings[time] = (int(rain), temp, humidity)
    if not readings:
        return {}

    times = sorted(readings)
    result = {}
    for lap in laps:
        start, duration = timestamp(lap.get("date_start")), lap.get("lap_duration")
        if start is None or not duration or duration <= 0:
            continue
        end = start + duration
        stop = bisect_right(times, end)
        if not stop or end - times[stop - 1] > 180:
            continue
        recent = times[bisect_right(times, end - 600):stop]
        fraction = sum(readings[t][0] for t in recent) / len(recent)
        values = (*readings[recent[-1]], round(fraction, 3))
        result[lap["driver_number"], lap["lap_number"]] = dict(zip(FEATURES, values))
    return result


def distance(a, b):
    """Weight similar temperatures and humidity, separating rain transitions."""
    if a["rainfall"] != b["rainfall"]:
        return None
    return ((a["track_temperature"] - b["track_temperature"]) / 3) ** 2 + (
        (a["humidity"] - b["humidity"]) / 10) ** 2 + (
        (a["rain_fraction_10m"] - b["rain_fraction_10m"]) / 0.25) ** 2
