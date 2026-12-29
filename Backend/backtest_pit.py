"""Compare lap-four scenarios to recorded changes, without treating them as optima."""
from statistics import median

from app.degradation import forecasts
from app.pit import optimise
from app.weather import conditions
from download_training import cached, races


def backtest():
    gaps = []
    inside = 0
    counts = {"stay_out": 0, "unavailable": 0, "no_change": 0}
    for race in races(2024):
        key = race["session_key"]
        stints, laps, observations = (cached(name, session_key=key)
                                      for name in ("stints", "laps", "weather"))
        weather = conditions(laps, observations)
        projections = forecasts(stints, laps, weather)
        finish = max(s["lap_end"] or 0 for s in stints)
        for stint in stints:
            if stint["lap_start"] != 1 or (stint["lap_end"] or 0) <= 4:
                continue
            car = stint["driver_number"]
            initial = stint["tyre_age_at_start"]
            point = dict(lap=4, age=None if initial is None else initial + 3,
                         compound=stint["compound"], weather=weather.get((car, 4)),
                         degradation=projections.get((car, 4)))
            plan = optimise([point], 4, finish, 22)
            if "reason" in plan:
                counts["unavailable"] += 1
                continue
            if not plan["stops"]:
                counts["stay_out"] += 1
                continue
            actual = stint["lap_end"]
            if not any(s["driver_number"] == car and s["lap_start"] == actual + 1 for s in stints):
                counts["no_change"] += 1
                continue
            gaps.append(abs(plan["best_pit_lap"] - actual))
            start, end = plan["window"]
            inside += start <= actual <= end
    print(dict(compared=len(gaps), median_lap_gap=median(gaps), inside_window=inside, **counts))


if __name__ == "__main__":
    backtest()
