import unittest

from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.strategy import router
from app.simulation import Scenario, simulate


class SimulationTest(unittest.TestCase):
    def setUp(self):
        self.driver = dict(number=1, stints=[dict(start=1, end=5, compound="SOFT"),
                                            dict(start=6, end=10, compound="HARD")],
                           replay=[dict(lap=n, compound="SOFT" if n <= 5 else "HARD",
                                        age=n - 1 if n <= 5 else n - 6 + 2)
                                   for n in range(1, 11)])
        self.results = [dict(driver_number=i, number_of_laps=10, duration=900 + i, position=i)
                        for i in (1, 2, 3)]

    def run_plan(self, stops, pauses=(), finish=10, **kwargs):
        scenario = Scenario(driver=1, lap=2, stops=[dict(lap=n, compound=c) for n, c in stops], **kwargs)
        return simulate(scenario, self.driver, finish, self.results, pauses)

    def test_recorded_identity(self):
        result = self.run_plan([(5, "HARD")])
        self.assertEqual(result["deltas"], [0] * 9)
        self.assertEqual(result["projection"]["projected_position"], 1)

    def test_extra_stop_and_free_change(self):
        stops = [(5, "HARD"), (7, "SOFT")]
        normal = self.run_plan(stops)
        free = self.run_plan(stops, [7])
        self.assertAlmostEqual(normal["delta"] - free["delta"], 22)
        self.assertEqual(normal["projection"]["projected_position"], 3)
        self.assertEqual(normal["deltas"][:6], [0] * 6)
        self.assertEqual(normal["deltas"][-1], normal["delta"])

    def test_invalid_scenarios(self):
        for stops in ([], [(1, "HARD")], [(10, "HARD")], [(5, "HARD"), (4, "SOFT")],
                      [(5, "HARD"), (5, "HARD")], [(5, "INTERMEDIATE")]):
            with self.assertRaises(ValueError):
                self.run_plan(stops)

    def test_shortened_run(self):
        result = self.run_plan([], finish=12, require_two=False)
        self.assertIsNone(result["projection"])
        self.assertIsNone(result["reference"])

    def test_reference_matches_itself(self):
        plan = self.run_plan([(5, "HARD")])["reference"]["stops"]
        result = self.run_plan([(s["lap"], s["compound"]) for s in plan])
        self.assertEqual(result["reference"]["delta"], 0)

    @patch("app.routers.strategy.finish_results")
    @patch("app.routers.strategy.race_data")
    @patch("app.routers.strategy.strategy")
    def test_api(self, strategy, race_data, results):
        strategy.return_value = dict(session_key=1, drivers=[self.driver])
        results.return_value = self.results
        race_data.return_value = ([], [], [dict(driver_number=i, lap_number=6, lap_duration=600)
                                          for i in range(5)])
        app = FastAPI()
        app.include_router(router)
        api = TestClient(app)
        url = "/strategy/2024-11-03/simulate"
        payload = dict(driver=1, lap=2, stops=[dict(lap=5, compound="HARD")])
        self.assertEqual(api.post(url, json=payload).json()["free_laps"], [5])
        self.assertEqual(api.post(url, json=dict(payload, loss=-2)).status_code, 422)
        self.assertEqual(api.post(url, json=dict(payload, stops=[])).status_code, 422)
        self.assertEqual(api.post(url, json=dict(payload, driver=44)).status_code, 404)
