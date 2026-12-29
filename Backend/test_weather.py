import unittest

from app.routers.strategy import predict
from app.weather import conditions, distance
from app.degradation import forecasts


def reading(minute, rain=0):
    return dict(date=f"2024-01-01T00:{minute:02}:00Z", rainfall=rain,
                track_temperature=32.5, humidity=70)


class WeatherTest(unittest.TestCase):
    def setUp(self):
        self.laps = [dict(driver_number=1, lap_number=6, lap_duration=60,
                          date_start="2024-01-01T00:10:00+00:00")]

    def test_only_known_readings_at_finish(self):
        matched = conditions(self.laps, [reading(12), reading(11, 1), reading(1, 1), reading(9)])
        self.assertEqual(matched[1, 6]["rainfall"], 1)
        self.assertEqual(matched[1, 6]["rain_fraction_10m"], 0.5)

    def test_unusable_observations(self):
        for obs in ([], [reading(7)], [reading(12)], [dict(reading(10), humidity=None)],
                    [dict(reading(10), date="invalid")]):
            self.assertFalse(conditions(self.laps, obs))

    def test_weather_affects_comparisons(self):
        rows = {"SOFT": [(6, 2, car, .5) for car in range(2, 8)]}
        dry = conditions(self.laps, [reading(11)])[1, 6]
        weather = {(car, 6): dry for car in range(1, 8)}
        self.assertTrue(predict(rows, 1, 6, 2, weather))
        weather[1, 6] = dict(dry, rainfall=1)
        self.assertFalse(predict(rows, 1, 6, 2, weather))
        for field in ("humidity", "track_temperature"):
            self.assertGreater(distance(dry, dict(dry, **{field: 50})), 0)

    def test_per_lap_fallback(self):
        laps = [dict(driver_number=car, lap_number=n, lap_duration=90)
                for car in range(1, 7) for n in range(1, 16)]
        stints = [dict(driver_number=1, compound="INTERMEDIATE", lap_start=1,
                       lap_end=15, tyre_age_at_start=0)]
        result = forecasts(stints, laps, conditions(self.laps, [reading(11, 1)]))
        self.assertTrue(result[1, 6]["weather_aware"])
        self.assertEqual(result[1, 6]["timing_only"], forecasts(stints, laps)[1, 6]["predicted"])
        self.assertFalse(result[1, 5]["weather_aware"])
        self.assertEqual(result[1, 5], forecasts(stints, laps)[1, 5])
