"""Counterfactual race times with a shared recorded driver baseline."""
from typing import Literal

from pydantic import BaseModel, Field

from app.pit import COSTS, SLICKS, current_cost, optimise, stint_cost


class Stop(BaseModel):
    lap: int = Field(gt=0, strict=True)
    compound: Literal["SOFT", "MEDIUM", "HARD", "INTERMEDIATE"]


class Scenario(BaseModel):
    driver: int = Field(gt=0)
    lap: int = Field(gt=0)
    loss: float = Field(default=22, ge=0, le=90)
    require_two: bool = True
    free_restarts: bool = True
    stops: list[Stop] = Field(max_length=12)


def finish_projection(results, driver, finish, delta):
    """Only rank a full-distance finisher against other full-distance cars."""
    field = [r for r in results if r.get("number_of_laps") == finish and
             not any(r.get(flag) for flag in ("dns", "dnf", "dsq"))]
    if not field or any(not isinstance(r.get("duration"), (int, float)) or
                        not r.get("position") for r in field):
        return None
    car = next((r for r in field if r["driver_number"] == driver), None)
    if not car:
        return None
    time = car["duration"] + delta
    place = 1 + sum((r["duration"], r["position"]) < (time, car["position"])
                    for r in field if r != car)
    return dict(actual_seconds=car["duration"], projected_seconds=round(time, 3),
                actual_position=car["position"], projected_position=place)


def simulate(scenario, driver, finish, results, pauses):
    points = {r["lap"]: r for r in driver["replay"]}
    start, end = scenario.lap, max(points)
    current = points.get(start)
    if not current or start >= end:
        raise ValueError("Select a lap before the end of this driver's recorded run.")
    future = range(start + 1, end + 1)
    if any(n not in points or points[n]["compound"] not in COSTS or points[n]["age"] is None
           for n in range(start, end + 1)):
        raise ValueError("Tyre data is incomplete or includes unsupported full wets.")
    laps = [s.lap for s in scenario.stops]
    if laps != sorted(set(laps)) or any(n < start or n >= end for n in laps):
        raise ValueError("Stops must be in increasing order from the selected lap to the penultimate lap.")
    used = {r["compound"] for n, r in points.items() if n <= start}
    used.update(s.compound for s in scenario.stops)
    if scenario.require_two and used <= set(SLICKS) and len(used) < 2:
        raise ValueError("Use two slick compounds or disable the dry tyre constraint.")

    actual = {s["start"] - 1: s["compound"] for s in driver["stints"] if s["start"] > start}
    free = {n for n in pauses if start <= n < end} if scenario.free_restarts else set()

    def trace(changes):
        # Charge a stop on the following lap. Identical changes retain recorded
        # starting ages so replaying the recorded strategy always gives zero.
        total, last, tyre, initial = 0, None, current["compound"], 0
        cumulative = []
        extrapolated = False
        for n in future:
            if n - 1 in changes:
                last = n
                tyre = changes[n - 1]
                initial = points[n]["age"] if actual.get(n - 1) == tyre else 0
                if n - 1 not in free:
                    total += scenario.loss
            if (tyre in SLICKS) != (points[n]["compound"] in SLICKS):
                raise ValueError("Keep recorded switches between slicks and intermediates on the same laps.")
            if last is None:
                k = n - start
                age = current["age"] + k
                total += current_cost(current, k) - current_cost(current, k - 1)
            else:
                age = initial + n - last
                total += stint_cost(tyre, age, 1)
            extrapolated |= age > COSTS[tyre]["max_age"]
            cumulative.append(total)
        return cumulative, extrapolated

    baseline, old_limit = trace(actual)
    custom, new_limit = trace({s.lap: s.compound for s in scenario.stops})
    deltas = [0] + [round(a - b, 3) for a, b in zip(custom, baseline)]
    reference = None
    if end == finish and all((points[n]["compound"] in SLICKS) ==
                             (current["compound"] in SLICKS) for n in future):
        plan = optimise(driver["replay"], start, end, scenario.loss, scenario.require_two)
        if "stops" in plan:
            costs, limit = trace({s["lap"]: s["compound"] for s in plan["stops"]})
            reference = dict(stops=plan["stops"], delta=round(custom[-1] - costs[-1], 3),
                             extrapolated=limit)
    return dict(end=end, delta=deltas[-1], deltas=deltas, reference=reference,
                free_laps=sorted(free), extrapolated=old_limit or new_limit,
                projection=finish_projection(results, scenario.driver, finish, deltas[-1])
                if end == finish else None)
