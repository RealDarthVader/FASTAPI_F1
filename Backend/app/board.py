"""Build a strategy board using only timing available at the snapshot."""
from collections import defaultdict
from datetime import datetime, timezone

from app.degradation import forecasts
from app.pit import optimise
from app.weather import conditions, timestamp


def track_state(messages):
    state = "Unknown"
    for item in messages:
        msg = (item.get("message") or "").upper()
        flag = item.get("flag") if item.get("scope") == "Track" else None
        if flag == "CHEQUERED" or msg == "SESSION FINISHED":
            return "Finished"
        if flag == "RED" or msg == "SESSION ABORTED":
            state = "Red flag"
        elif "VIRTUAL SAFETY CAR" in msg:
            state = "Virtual safety car"
        elif "SAFETY CAR" in msg and item.get("category") == "SafetyCar":
            state = "Safety car"
        elif flag in ("GREEN", "CLEAR") or msg == "SESSION STARTED":
            state = "Green"
        elif flag in ("YELLOW", "DOUBLE YELLOW"):
            state = "Yellow"
    return state


def lap_end(row):
    start = timestamp(row.get("date_start"))
    seconds = row.get("lap_duration")
    return start + seconds if start and seconds and seconds > 0 else None


def replay_clock(laps, lap):
    # Sample just before the next leader lap, including time for cars behind.
    ends = [lap_end(r) for r in laps if r["lap_number"] == lap and lap_end(r)]
    if not ends:
        raise ValueError("No completed laps at this point")
    return min(ends) + 45


def board(data, cutoff, finish, loss, replay_lap=None):
    def available(resource):
        rows = [r for r in data.get(resource, []) if (timestamp(r.get("date")) or float("inf")) <= cutoff]
        return sorted(rows, key=lambda r: r["date"])

    positions = {r["driver_number"]: r["position"] for r in available("position")}
    gaps = {r["driver_number"]: r.get("gap_to_leader") for r in available("intervals")}
    messages = available("race_control")
    state = track_state(messages)
    times = defaultdict(dict)
    completed = []
    latest = {}
    for row in data["laps"]:
        n = row.get("lap_number")
        end = lap_end(row)
        if not n or not end or end > cutoff or (replay_lap and n > replay_lap):
            continue
        completed.append(row)
        car = row["driver_number"]
        times[car][n] = row["lap_duration"]
        if car not in latest or n > latest[car]["lap_number"]:
            latest[car] = row

    if replay_lap and replay_lap == finish:
        state = "Finished"
    weather = conditions(completed, available("weather"))
    histories = defaultdict(list)
    clipped = []
    for stint in sorted(data["stints"], key=lambda r: r.get("lap_start") or 0):
        car, start = stint["driver_number"], stint.get("lap_start")
        if car not in latest or not start:
            continue
        last = latest[car]["lap_number"]
        if start > last:
            continue
        end = min(stint.get("lap_end") or last, last)
        # The model excludes pit-in laps. Keep the latest completed lap
        # eligible when no newer set has been observed.
        clipped.append(dict(stint, lap_end=end + int(end == last)))
        initial = stint.get("tyre_age_at_start")
        for n in range(start, end + 1):
            histories[car].append(dict(lap=n, compound=stint.get("compound") or "UNKNOWN",
                                       age=initial + n - start if initial is not None else None))
    predictions = forecasts(clipped, completed, weather)
    drivers = []
    for driver in data["drivers"]:
        car = driver["driver_number"]
        last = latest.get(car)
        n = last["lap_number"] if last else 0
        history = histories[car]
        tyre = history[-1] if history and history[-1]["lap"] == n else {}
        reading = weather.get((car, n))
        prediction = predictions.get((car, n))
        delayed = not last or cutoff - lap_end(last) > 240
        plan = None
        if tyre and not delayed and state == "Green" and (not finish or n < finish):
            tyre.update(weather=reading, degradation=prediction)
            if finish:
                plan = optimise(history, n, finish, loss)
        else:
            prediction = None
        progress = None
        if last and not delayed and state not in ("Red flag", "Finished"):
            progress = min(0.999, max(0, (cutoff - lap_end(last)) / last["lap_duration"]))
        drivers.append(dict(color=driver.get("team_colour"), progress=progress,
                            sectors=[last.get(f"duration_sector_{i}") for i in (1, 2, 3)] if last else [],
                            times=times[car], number=car, code=driver.get("name_acronym"), name=driver.get("full_name"),
                            team=driver.get("team_name"), position=positions.get(car), gap=gaps.get(car),
                            lap=n, last_time=last["lap_duration"] if last else None,
                            compound=tyre.get("compound"), age=tyre["age"] + 1 if tyre.get("age") is not None else None,
                            weather=reading, delayed=delayed, plan=plan,
                            forecast=prediction["predicted"] if prediction and
                            (not finish or n + 5 <= finish) else None))
    drivers.sort(key=lambda d: (d["position"] or 999, d["number"]))
    return dict(track=state, lap=max((d["lap"] for d in drivers), default=0),
                finish=finish, drivers=drivers, loss=loss,
                as_of=datetime.fromtimestamp(cutoff, timezone.utc).isoformat(),
                messages=[dict(lap=m.get("lap_number"), text=m.get("message"))
                          for m in reversed(messages[-4:])])
