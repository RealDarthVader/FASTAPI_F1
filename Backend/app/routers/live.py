"""Server-only OpenF1 polling and separate historical timing playback."""
from datetime import date, datetime, timezone
from functools import lru_cache
import os
from threading import Lock
import time

import requests
from fastapi import APIRouter, HTTPException, Query, Response

from app.board import board, replay_clock
from app.routers.strategy import fetch, race_data, sessions
from app.weather import timestamp

router = APIRouter(prefix="/live", tags=["Race dashboard"])
_lock = Lock()
_cached = None
_until = 0
_access = None
_expiry = 0


def bearer():
    global _access, _expiry
    token = os.getenv("OPENF1_TOKEN")
    if token:
        return token
    username, password = os.getenv("OPENF1_USERNAME"), os.getenv("OPENF1_PASSWORD")
    if not username or not password:
        return None
    if _access and time.monotonic() < _expiry:
        return _access
    response = requests.post("https://api.openf1.org/token",
                             data=dict(username=username, password=password), timeout=8)
    response.raise_for_status()
    auth = response.json()
    _access = auth["access_token"]
    _expiry = time.monotonic() + max(0, int(auth.get("expires_in", 3600)) - 90)
    return _access


def poll(now):
    token = bearer()
    if not token:
        return dict(status="unconfigured", detail="OpenF1 live access is not configured. Try a race replay.")

    def get(resource, **params):
        response = requests.get(f"https://api.openf1.org/v1/{resource}", params=params,
                                headers={"Authorization": f"Bearer {token}"}, timeout=8)
        response.raise_for_status()
        rows = response.json()
        if not isinstance(rows, list):
            raise ValueError("Invalid feed")
        return rows

    races = get("sessions", year=now.year, session_name="Race")
    clock = now.timestamp()
    race = next((r for r in races if not r.get("is_cancelled") and
                 timestamp(r["date_start"]) <= clock <= timestamp(r["date_end"]) + 7200), None)
    if not race:
        upcoming = sorted((r for r in races if not r.get("is_cancelled") and
                           timestamp(r["date_start"]) > clock), key=lambda r: r["date_start"])
        return dict(status="idle", detail="No Grand Prix is running.",
                    next_race=upcoming[0]["date_start"] if upcoming else None)

    key = race["session_key"]
    data = {}
    for name in ("drivers", "laps", "stints", "position", "race_control", "weather", "intervals"):
        params = {"session_key": key}
        if name == "intervals":
            params["date>"] = datetime.fromtimestamp(clock - 90, timezone.utc).isoformat()
        try:
            data[name] = get(name, **params)
        except requests.RequestException as exc:
            if name not in ("intervals", "weather") or getattr(exc.response, "status_code", 0) in (401, 403, 429):
                raise
            data[name] = []
    return dict(status="live", circuit=race["circuit_short_name"], key=key,
                cutoff=now.timestamp(), data=data)


def shared_feed():
    global _cached, _until, _expiry
    with _lock:
        if _cached is not None and time.monotonic() < _until:
            return _cached
        try:
            snapshot = poll(datetime.now(timezone.utc))
        except (requests.RequestException, ValueError, TypeError, KeyError) as exc:
            code = getattr(getattr(exc, "response", None), "status_code", None)
            detail = "OpenF1 timing unavailable. Reconnecting automatically."
            if code in (401, 403):
                _expiry = 0
                detail = "OpenF1 rejected live access. Check the server credentials and subscription."
            if code == 429:
                detail = "OpenF1 rate limit reached. Retrying in one minute."
            snapshot = dict(status="offline", detail=detail)
        _cached = snapshot
        _until = time.monotonic() + (12 if snapshot["status"] == "live" else 55)
        return snapshot


@router.get("")
def live(response: Response, finish: int | None = Query(None, ge=2, le=150),
         loss: int = Query(22, ge=0, le=60)):
    response.headers["Cache-Control"] = "no-store"
    feed = shared_feed()
    if feed["status"] != "live":
        return feed
    data = feed["data"]
    view = board(data, feed["cutoff"], finish, loss)
    status = "live"
    if view["track"] == "Finished":
        status = "finished"
    elif not view["lap"] or not view["drivers"]:
        status = "waiting"
    elif all(d["delayed"] for d in view["drivers"]):
        status = "stale"
    return dict(status=status, circuit=feed["circuit"], key=feed["key"], **view)


@lru_cache(maxsize=3)
def archive(key):
    drivers, stints, laps = race_data(key)
    data = dict(drivers=drivers, stints=stints, laps=laps)
    for resource in ("position", "race_control", "weather", "intervals"):
        data[resource] = fetch(resource, session_key=key)
    return data


@router.get("/replay/{race_date}")
def replay(race_date: date, lap: int = Query(10, ge=2, le=150),
           loss: int = Query(22, ge=0, le=60)):
    if race_date.year < 2023 or race_date >= datetime.now(timezone.utc).date():
        raise HTTPException(422, "Choose a past race from 2023 onwards.")
    try:
        race = next((r for r in sessions(race_date.year) if not r.get("is_cancelled")
                     and r["date_start"][:10] == race_date.isoformat()), None)
        if not race:
            raise HTTPException(404, "Race unavailable.")
        key = race["session_key"]
        data = archive(key)
        finish = max(s.get("lap_end") or 0 for s in data["stints"])
        lap = min(lap, finish)
        cutoff = replay_clock(data["laps"], lap)
        return dict(status="replay", circuit=race["circuit_short_name"], key=key,
                    **board(data, cutoff, finish, loss, lap))
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "Archive unavailable. Retry shortly or select another race.") from exc
