import unittest
from unittest.mock import patch
from datetime import date

from app.routers.strategy import predict, strategy, race_data, sessions


class StrategyTest(unittest.TestCase):
    def test_sparse_or_distant_samples(self):
        rows = {"WET": [(4, 2, 1, -1)] * 10, "SOFT": [(20, 2, 2, 1)] * 10}
        self.assertEqual(predict(rows, 3, 4, 2), [])
        self.assertEqual(predict(rows, 1, 4, 2), [])

    def test_order_and_target_exclusion(self):
        rows = {c: [(4, 2, i, delta) for i in range(6)]
                for c, delta in [("HARD", 1), ("SOFT", -1)]}
        estimates = predict(rows, 1, 4, 2)
        self.assertEqual([e["compound"] for e in estimates], ["SOFT", "HARD"])
        self.assertEqual(estimates[0]["samples"], 5)

    @patch("app.routers.strategy.fetch")
    def test_replay(self, fetch):
        self.addCleanup(race_data.cache_clear)
        self.addCleanup(sessions.cache_clear)
        cars = range(1, 8)
        fetch.side_effect = [
            [dict(date_start="2024-11-03T15:30", session_key=42, circuit_short_name="Interlagos")],
            [dict(driver_number=i, full_name=str(i), team_name="Team") for i in cars],
            [dict(driver_number=i, compound="INTERMEDIATE", tyre_age_at_start=0,
                  lap_start=start, lap_end=end) for i in cars
             for start, end in [(1, 32 if i == 1 else 28), (33 if i == 1 else 29, 69)]],
            [dict(driver_number=i, lap_number=n, lap_duration=90 + i / 10)
             for i in cars for n in range(1, 70)],
            []
        ]
        driver = strategy(date(2024, 11, 3))["drivers"][0]
        self.assertEqual(len(driver["stints"]), 2)
        self.assertEqual(driver["replay"][32]["age"], 0)
        self.assertEqual(driver["alternative"], 2)
        self.assertEqual(len(driver["replay"][12]["estimates"]), 1)
