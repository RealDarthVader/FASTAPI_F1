import unittest

from app.degradation import FEATURES, forecasts, windows


class DegradationTest(unittest.TestCase):
    def setUp(self):
        self.stints = [dict(driver_number=1, compound="MEDIUM", lap_start=1,
                            lap_end=15, tyre_age_at_start=2)]
        self.laps = [dict(driver_number=car, lap_number=n,
                          lap_duration=90 + (1 if car == 1 and n > 5 else 0))
                     for n in range(1, 16) for car in range(1, 7)]

    def rows(self):
        return {key: (values, label) for key, values, label in windows(self.stints, self.laps)}

    def test_future_is_label_only(self):
        before = self.rows()[1, 5]
        self.assertEqual(before[1], 1)
        self.assertEqual(before[0][FEATURES.index("age")], 7)
        for row in self.laps:
            if row["lap_number"] > 5 and row["driver_number"] == 1:
                row["lap_duration"] += 1
        after = self.rows()[1, 5]
        self.assertEqual(after[1], 2)
        self.assertEqual(before[0], after[0])
        self.assertNotIn((1, 3), self.rows())

    def test_no_crossing_even_on_identical_compound(self):
        self.stints[0]["lap_end"] = 8
        self.stints.append(dict(self.stints[0], lap_start=9, lap_end=15))
        rows = self.rows()
        self.assertIsNone(rows[1, 5][1])
        self.assertNotIn((1, 10), rows)

    def test_missing_lap(self):
        self.laps = [row for row in self.laps if row["lap_number"] != 6]
        self.assertIsNone(self.rows()[1, 5][1])
        self.assertNotIn((1, 8), self.rows())

    def test_saved_model(self):
        result = forecasts(self.stints, self.laps)
        self.assertIsInstance(result[1, 5]["predicted"], float)
        self.assertEqual(result[1, 5]["observed"], 1)
        self.stints[0]["compound"] = "WET"
        self.assertFalse(forecasts(self.stints, self.laps))
