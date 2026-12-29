import unittest
from datetime import datetime, timedelta, timezone

from app.telemetry import lap_trace


class LapTraceTest(unittest.TestCase):
    def setUp(self):
        start = datetime(2024, 11, 3, tzinfo=timezone.utc)
        self.lap = dict(date_start=start.isoformat(), lap_duration=60)
        self.rows = [dict(date=(start + timedelta(seconds=i)).isoformat(),
                          speed=180, throttle=100 if i < 30 else 0, brake=100 if i >= 45 else 0)
                     for i in range(61)]

    def test_speed_and_percentages(self):
        trace = lap_trace(self.lap, list(reversed(self.rows)))
        self.assertEqual(trace["distance"], 3000)
        self.assertEqual(trace["speed"], [180] * 301)
        self.assertEqual(trace["elapsed"][150], 30)
        self.assertEqual([trace[k] for k in ("full", "brake", "partial")], [50, 25, 25])

    def test_partial_lap_rejected(self):
        for rows in ([], self.rows[10:], self.rows[:25] + self.rows[29:]):
            with self.assertRaises(ValueError):
                lap_trace(self.lap, rows)

    def test_delta_matches_lap_times(self):
        first = lap_trace(self.lap, self.rows)
        second = lap_trace(dict(self.lap, lap_duration=59.7), self.rows)
        self.assertEqual(first["elapsed"][0], second["elapsed"][0])
        self.assertAlmostEqual(first["elapsed"][-1] - second["elapsed"][-1], .3)
