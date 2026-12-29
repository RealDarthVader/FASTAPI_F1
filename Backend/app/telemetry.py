"""Interpolate archived car samples along a common lap distance axis."""
import numpy as np

from app.weather import timestamp


def lap_trace(lap, rows):
    seconds = lap["lap_duration"]
    origin = timestamp(lap["date_start"])
    samples = sorted((timestamp(r["date"]) - origin, r["speed"], r["throttle"], r["brake"])
                     for r in rows if all(r.get(key) is not None for key in
                                          ("date", "speed", "throttle", "brake")))
    data = np.asarray([r for r in samples if -1 <= r[0] <= seconds + 1], dtype=float)
    if len(data) < 30:
        raise ValueError("Insufficient car data")
    t, speed, throttle, brake = data.T
    if t[0] > 1 or t[-1] < seconds - 1 or max(np.diff(t)) > 2:
        raise ValueError("Incomplete lap")
    # Include exact timing boundaries so endpoint deltas match official laps.
    times = np.r_[0, t[(t > 0) & (t < seconds)], seconds]
    velocity = np.interp(times, t, speed)
    distance = np.r_[0, np.cumsum(np.diff(times) * (velocity[1:] + velocity[:-1]) / 7.2)]
    if distance[-1] <= 0:
        raise ValueError("No movement")
    targets = np.linspace(0, distance[-1], 301)
    elapsed = np.interp(targets, distance, times)
    elapsed[0], elapsed[-1] = 0, seconds
    mid = (times[:-1] + times[1:]) / 2
    indices = np.searchsorted((t[1:] + t[:-1])/2, mid)
    braking = brake[indices] > 0
    full = (throttle[indices] >= 98) & ~braking
    weights = np.diff(times) * 100 / seconds
    return dict(speed=np.interp(targets, distance, velocity).round(1).tolist(),
                elapsed=elapsed.round(3).tolist(), full=round(float(weights[full].sum()), 1),
                brake=round(float(weights[braking].sum()), 1),
                partial=round(float(weights[~(braking | full)].sum()), 1),
                distance=round(float(distance[-1])))
