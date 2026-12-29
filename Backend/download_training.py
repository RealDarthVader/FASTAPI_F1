"""Download historical race timing for offline training."""
import json
import time
from pathlib import Path

import requests

from app.routers.strategy import fetch

CACHE = Path(__file__).parent / ".fastf1_cache" / "training"


def cached(resource, **params):
    file = CACHE / f"{resource}-{next(iter(params.values()))}.json"
    if file.exists():
        return json.loads(file.read_text())
    for attempt in range(3):
        try:
            time.sleep(1.2)
            records = fetch(resource, **params)
            if records:
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(json.dumps(records))
                return records
        except requests.RequestException as exc:
            print(exc, flush=True)
        time.sleep(4 * (attempt + 1))
    raise RuntimeError(f"Could not retrieve {resource} {params}")


def races(year):
    return sorted((r for r in cached("sessions", year=year, session_name="Race")
                   if not r.get("is_cancelled")), key=lambda r: r["date_start"])


if __name__ == "__main__":
    for year in (2023, 2024):
        for race in races(year):
            print(race["date_start"], race["session_key"], flush=True)
            try:
                for resource in ("stints", "laps", "weather"):
                    cached(resource, session_key=race["session_key"])
            except RuntimeError as exc:
                print(exc)
