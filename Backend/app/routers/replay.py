"""Historical race playback and circuit geometry from the OpenF1 archive."""
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache

import requests
from fastapi import APIRouter, HTTPException, Query

from app.board import board, replay_clock
from app.telemetry import lap_trace
from app.routers.strategy import fetch, race_data, sessions
from app.weather import timestamp

router = APIRouter(prefix="/replay", tags=["Race replay"])


def race_for(race_date):
    if race_date.year < 2023 or race_date >= datetime.now(timezone.utc).date():
        raise HTTPException(422, "Choose a past race from 2023 onwards.")
    race = next((r for r in sessions(race_date.year) if not r.get("is_cancelled")
                 and r["date_start"][:10] == race_date.isoformat()), None)
    if not race:
        raise HTTPException(404, "Race unavailable.")
    return race


@lru_cache(maxsize=32)
def geometry(key):
    # A single uninterrupted flying lap provides both a path and sector boundaries.
    laps = race_data(key)[2]
    candidates = [r for r in laps if r.get("date_start") and r.get("lap_duration")
                  and not r.get("is_pit_out_lap") and r.get("lap_number", 0) > 1
                  and all(r.get(f"duration_sector_{i}") for i in (1, 2, 3))]
    lap = min(candidates, key=lambda r: r["lap_duration"])
    start = datetime.fromisoformat(lap["date_start"].replace("Z", "+00:00"))
    duration = lap["lap_duration"]
    end = start + timedelta(seconds=duration)
    rows = fetch("location", **{"session_key": key, "driver_number": lap["driver_number"],
                                 "date>": start.isoformat(), "date<": end.isoformat()})
    points = sorted([(timestamp(r["date"]) - start.timestamp(), r["x"], -r["y"])
                     for r in rows if r.get("x") or r.get("y")])
    if len(points) < 80:
        raise ValueError("Incomplete trace")
    first = lap["duration_sector_1"]
    second = first + lap["duration_sector_2"]
    return dict(points=[[round(t / duration, 4), x, y] for t, x, y in points],
                sectors=[first / duration, second / duration])


@router.get("/{race_date}/circuit")
def circuit(race_date: date):
    try:
        return geometry(race_for(race_date)["session_key"])
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "Circuit trace unavailable.") from exc


@lru_cache(maxsize=3)
def archive(key):
    drivers, stints, laps = race_data(key)
    data = dict(drivers=drivers, stints=stints, laps=laps)
    for resource in ("position", "race_control", "weather", "intervals"):
        data[resource] = fetch(resource, session_key=key)
    return data


@router.get("/{race_date}")
def replay(race_date: date, lap: int = Query(10, ge=2, le=150),
           loss: int = Query(22, ge=0, le=60)):
    try:
        race = race_for(race_date)
        key = race["session_key"]
        data = archive(key)
        finish = max(s.get("lap_end") or 0 for s in data["stints"])
        lap = min(lap, finish)
        cutoff = replay_clock(data["laps"], lap)
        return dict(status="replay", circuit=race["circuit_short_name"], key=key,
                    **board(data, cutoff, finish, loss, lap))
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "Archive unavailable. Retry shortly or select another race.") from exc


@lru_cache(maxsize=24)
def sample_block(key, driver, block):
    # Group consecutive laps to avoid upstream calls on every playback tick.
    laps = [r for r in race_data(key)[2] if r["driver_number"] == driver
            and r.get("lap_number") and r["lap_number"] // 10 == block
            and r.get("date_start") and 0 < (r.get("lap_duration") or 0) < 300]
    start = min(timestamp(r["date_start"]) for r in laps) - 1
    end = max(timestamp(r["date_start"]) + r["lap_duration"] for r in laps) + 1
    return fetch("car_data", **{"session_key": key, "driver_number": driver,
                                "date>": datetime.fromtimestamp(start, timezone.utc).isoformat(),
                                "date<": datetime.fromtimestamp(end, timezone.utc).isoformat()})


@router.get("/{race_date}/telemetry")
def telemetry(race_date: date, driver: int = Query(gt=0), lap: int = Query(ge=2, le=150)):
    try:
        key = race_for(race_date)["session_key"]
        point = next((r for r in race_data(key)[2] if r["driver_number"] == driver
                      and r.get("lap_number") == lap), None)
        if not point or not point.get("date_start") or not 0 < (point.get("lap_duration") or 0) < 300:
            raise HTTPException(404, "No timed lap for this driver.")
        return lap_trace(point, sample_block(key, driver, lap // 10))
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "Car telemetry unavailable for this lap.") from exc
