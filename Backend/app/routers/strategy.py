"""Historical compound comparisons using the OpenF1 race archive."""
from collections import defaultdict
from datetime import date
from functools import lru_cache
from statistics import median

import requests
from fastapi import APIRouter, HTTPException, Query
from app.pit import optimise
from app.simulation import Scenario, simulate
from app.degradation import forecasts, validation, WEATHER_MODEL
from app.weather import conditions, distance as weather_distance

router = APIRouter(prefix="/strategy", tags=["Tyre strategy"])
COMPOUNDS = {"SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET"}


def fetch(resource, **params):
    response = requests.get(
        f"https://api.openf1.org/v1/{resource}", params=params, timeout=20
    )
    response.raise_for_status()
    return response.json()


@lru_cache(maxsize=8)
def sessions(year):
    races = fetch("sessions", year=year, session_name="Race")
    if not races:
        raise HTTPException(404, "No races available for this season.")
    return races


def training_rows(laps, sets):
    # Compare to the same lap's field median to absorb common changes in pace.
    times = defaultdict(dict)
    for row in laps:
        lap, driver = row["lap_number"], row["driver_number"]
        seconds = row.get("lap_duration")
        if lap and lap > 1 and seconds and seconds > 0 and not row.get("is_pit_out_lap"):
            times[lap][driver] = seconds

    rows = defaultdict(list)
    for lap, field in times.items():
        if len(field) < 5:
            continue
        baseline = median(field.values())
        for driver, seconds in field.items():
            tyre = sets.get((driver, lap))
            if not tyre or abs(seconds - baseline) > baseline * 0.05:
                continue
            compound, age, last = tyre
            if compound in COMPOUNDS and age is not None and not last:
                rows[compound].append((lap, age, driver, seconds - baseline))
    return rows


def predict(rows, driver, lap, age, weather=None):
    """Distance-weighted nearest-neighbour regression in lap and tyre age."""
    estimates = []
    if age is None:
        return estimates
    current = (weather or {}).get((driver, lap))
    for compound, samples in rows.items():
        nearby = []
        for number, life, car, delta in samples:
            if abs(number - lap) > 3 or abs(life - age) > 6:
                continue
            if car == driver and number == lap:
                continue
            distance = (number - lap) ** 2 + ((life - age) / 2) ** 2
            if current:
                sample = weather.get((car, number))
                penalty = weather_distance(current, sample) if sample else None
                if penalty is None:
                    continue
                distance += penalty
            # Prefer evidence from this car when available.
            distance += 4 if car != driver else 0
            nearby.append((distance, car, delta))
        neighbors = sorted(nearby, key=lambda item: item[0])[:15]
        if len(neighbors) < 5 or len({car for _, car, _ in neighbors}) < 2:
            continue
        weights = [1 / (1 + d) for d, _, _ in neighbors]
        pace = sum(w * r[2] for w, r in zip(weights, neighbors)) / sum(weights)
        estimates.append(dict(compound=compound, delta=round(pace, 3), samples=len(neighbors)))
    return sorted(estimates, key=lambda item: item["delta"])


def closest_alternative(driver, field, pace):
    """Find a different full-distance plan from a similarly paced car."""
    car = driver["number"]
    reference = pace[car]
    candidates = []
    for other in field:
        if other["stints"] == driver["stints"] or len(other["replay"]) != len(driver["replay"]):
            continue
        comparison = pace[other["number"]]
        common = reference.keys() & comparison.keys()
        if len(common) >= 10:
            gap = median(abs(reference[i] - comparison[i]) for i in common)
            candidates.append((gap, other["number"]))
    return min(candidates)[1] if candidates else None


def analyze(drivers, stints, laps, observations=()):
    weather = conditions(laps, observations)
    sets = {}
    runs = defaultdict(list)
    for stint in sorted(stints, key=lambda s: s.get("lap_start") or 0):
        start, end = stint.get("lap_start"), stint.get("lap_end")
        if not start or not end or start > end:
            continue
        car = stint["driver_number"]
        compound = stint.get("compound") or "UNKNOWN"
        initial = stint.get("tyre_age_at_start")
        runs[car].append(dict(start=start, end=end, compound=compound))
        for lap in range(start, end + 1):
            age = None if initial is None else initial + lap - start
            sets[car, lap] = compound, age, lap == end

    rows = training_rows(laps, sets)
    projections = forecasts(stints, laps, weather)
    distance = max((n for _, n in sets), default=0)
    result = []
    for driver in drivers:
        car = driver["driver_number"]
        if not runs[car]:
            continue
        replay = [
            dict(lap=lap, compound=compound, age=age,
                 degradation=projections.get((car, lap)) if lap + 5 <= distance else None,
                 weather=weather.get((car, lap)),
                 estimates=predict(rows, car, lap, age, weather))
            for (number, lap), (compound, age, _) in sets.items() if number == car
        ]
        result.append(dict(number=car, name=driver["full_name"], team=driver["team_name"],
                           stints=runs[car], replay=replay))
    if not result:
        raise HTTPException(404, "No driver stints available for this race.")
    pace = defaultdict(dict)
    for samples in rows.values():
        for lap, _, car, delta in samples:
            pace[car][lap] = delta
    for driver in result:
        driver["alternative"] = closest_alternative(driver, result, pace)
    return sorted(result, key=lambda d: d["number"])


@lru_cache(maxsize=12)
def race_data(key):
    return tuple(fetch(resource, session_key=key) for resource in ("drivers", "stints", "laps"))


class WeatherUnavailable(Exception):
    """Allow timing-only replay and retry weather on the next request."""


@lru_cache(maxsize=12)
def weather_replay(key):
    data = race_data(key)
    try:
        observations = fetch("weather", session_key=key)
    except (requests.RequestException, ValueError) as exc:
        raise WeatherUnavailable from exc
    if not isinstance(observations, list) or not observations:
        raise WeatherUnavailable
    return analyze(*data, observations)


@router.get("/{race_date}")
def strategy(race_date: date):
    if race_date.year < 2023 or race_date >= date.today():
        raise HTTPException(422, "Select a past race from 2023 onwards.")
    try:
        for race in sessions(race_date.year):
            if race["date_start"][:10] == race_date.isoformat() and not race.get("is_cancelled"):
                key = race["session_key"]
                try:
                    drivers = weather_replay(key)
                except WeatherUnavailable:
                    drivers = analyze(*race_data(key))
                return dict(circuit=race["circuit_short_name"], session_key=key, drivers=drivers,
                            validation=validation(), weather_validation=validation(WEATHER_MODEL))
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "OpenF1 timing is unavailable. Try again shortly.") from exc
    raise HTTPException(404, "No race timing found on this date.")


@router.get("/{race_date}/pit")
def pit_strategy(race_date: date, driver: int = Query(gt=0), lap: int = Query(gt=0),
                 loss: float = Query(22, ge=0, le=90), require_two: bool = True):
    field = strategy(race_date)["drivers"]
    selected = next((d for d in field if d["number"] == driver), None)
    if not selected:
        raise HTTPException(404, "Driver unavailable for this race.")
    finish = max(point["lap"] for d in field for point in d["replay"])
    return optimise(selected["replay"], lap, finish, loss, require_two)


@lru_cache(maxsize=12)
def finish_results(key):
    return fetch("session_result", session_key=key)


@router.post("/{race_date}/simulate")
def simulate_strategy(race_date: date, scenario: Scenario):
    race = strategy(race_date)
    driver = next((d for d in race["drivers"] if d["number"] == scenario.driver), None)
    if not driver:
        raise HTTPException(404, "Driver unavailable for this race.")
    finish = max(p["lap"] for d in race["drivers"] for p in d["replay"])
    key = race["session_key"]
    laps = race_data(key)[2]
    # Very long laps across several cars signal a possible interruption.
    long_laps = defaultdict(set)
    for row in laps:
        if (row.get("lap_duration") or 0) > 300 and row.get("lap_number"):
            long_laps[row["lap_number"] - 1].add(row["driver_number"])
    pauses = {n for n, cars in long_laps.items() if len(cars) >= 5}
    try:
        results = finish_results(key)
    except (requests.RequestException, ValueError):
        results = []
    try:
        return simulate(scenario, driver, finish, results, pauses)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
