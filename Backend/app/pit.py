"""Optimise a replay scenario after a completed lap, without future stint data."""
from functools import lru_cache
import json
from pathlib import Path

COSTS = json.loads(Path(__file__).with_name("pit_costs.json").read_text())
SLICKS = ("SOFT", "MEDIUM", "HARD")


def stint_cost(compound, age, laps):
    # Common race pace cancels between plans of equal distance.
    curve = COSTS[compound]
    return laps * (curve["offset"] + curve["slope"] * (age + (laps - 1) / 2))


@lru_cache(maxsize=1024)
def fresh_plan(laps, choices, required_change, stops):
    """Lowest tyre cost after the first stop, allowing one further stop."""
    best = None
    for compound in choices:
        for length in (range(1, laps) if stops else (laps,)):
            cost = stint_cost(compound, 0, length)
            rest = ()
            change = required_change if required_change == compound else None
            if stops:
                tail = fresh_plan(laps - length, choices, change, stops - 1)
                if tail is None:
                    continue
                cost += tail[0]
                rest = tail[1]
            elif change:
                continue
            if best is None or cost < best[0]:
                best = cost, ((compound, length),) + rest
    return best


def current_cost(current, length):
    compound = current["compound"]
    age = current["age"] + 1
    forecast = current.get("degradation")
    # Only adjust the next five laps on the existing set. Do not compound
    # a short-term forecast into an entire race of predicted pace loss.
    correction = 0
    if forecast:
        correction = forecast["predicted"] - 5 * COSTS[compound]["slope"]

    horizon = min(5, length)
    return stint_cost(compound, age, length) + correction * horizon * (horizon + 1) / 10


def optimise(replay, lap, finish, loss, require_two=True):
    current = next((point for point in replay if point["lap"] == lap), None)
    if current is None:
        return {"reason": "No timing for this driver on this lap."}
    remaining = finish - lap
    if remaining <= 1:
        return {"reason": "No pit opportunity remains after this lap."}
    compound = current["compound"]
    if compound not in COSTS or current["age"] is None:
        return {"reason": "Insufficient tyre age or compound data for a plan."}
    weather = current.get("weather")
    if weather and weather["rainfall"] and compound in SLICKS:
        return {"reason": "Rain on slicks. A reliable crossover to wet tyres cannot be estimated."}
    choices = SLICKS if compound in SLICKS else ("INTERMEDIATE",)
    used = {point["compound"] for point in replay if point["lap"] <= lap}
    required = compound if require_two and compound in SLICKS and used == {compound} else None
    age = current["age"] + 1
    forecast = current.get("degradation")
    options = []
    if not required:
        options.append((current_cost(current, remaining), remaining, ()))
    for length in range(1, remaining):
        for stops in (1, 2):
            tail = fresh_plan(remaining - length, choices, required, stops - 1)
            if tail:
                options.append((current_cost(current, length) + stops * loss + tail[0], length, tail[1]))

    options.sort(key=lambda plan: plan[0])
    best, first, fresh = options[0]
    stops = []
    end = lap + first
    extrapolated = age + first - 1 > COSTS[compound]["max_age"]
    for tyre, length in fresh:
        stops.append(dict(lap=end, compound=tyre))
        extrapolated |= length - 1 > COSTS[tyre]["max_age"]
        end += length

    # Even if staying out wins, offer the best alternative involving a stop.
    pit_cost, pit_length, pit_plan = next(option for option in options if option[2])
    sequence = tuple(c for c, _ in pit_plan)
    close = {n for cost, n, plan in options if cost <= pit_cost + 1 and
             tuple(c for c, _ in plan) == sequence}
    low = high = pit_length
    while low - 1 in close:
        low -= 1
    while high + 1 in close:
        high += 1
    window = [lap + low, lap + high]

    def gap(predicate):
        return next((round(cost - best, 2) for cost, n, plan in options
                     if predicate(n, plan)), None)

    return dict(stops=stops, window=window, finish=finish, pit_loss=loss,
                change_required=bool(required), extrapolated=extrapolated,
                forecast_used=bool(forecast), pit_next_gap=gap(lambda n, p: n == 1),
                stay_out_gap=gap(lambda n, p: not p),
                best_stop_gap=round(pit_cost - best, 2),
                best_pit_lap=lap + pit_length, best_pit_compound=sequence[0])
