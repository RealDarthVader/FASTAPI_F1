import itertools
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.pit import optimise, SLICKS, stint_cost
from app.routers.strategy import router


class PitTest(unittest.TestCase):
    def setUp(self):
        self.replay = [dict(lap=4, compound="SOFT", age=3)]

    def test_no_future_stints_or_observed_pace(self):
        plan = optimise(self.replay, 4, 57, 22)
        self.replay.append(dict(lap=5, compound="HARD", age=0))
        self.assertEqual(plan, optimise(self.replay, 4, 57, 22))
        self.assertIsNone(plan["stay_out_gap"])
        self.assertNotEqual(plan["stops"][0]["compound"], "SOFT")
        self.assertLessEqual(plan["window"][0], plan["best_pit_lap"])
        self.assertGreaterEqual(plan["window"][1], plan["best_pit_lap"])

    def test_price_and_requirements(self):
        self.assertFalse(optimise(self.replay, 4, 57, 60, False)["stops"])
        self.assertEqual(len(optimise(self.replay, 4, 57, 0)["stops"]), 2)
        past = [dict(lap=1, compound="HARD", age=1)]
        self.assertFalse(optimise(past + self.replay, 4, 57, 60)["change_required"])

    def test_rain_and_unsupported_cases(self):
        point = self.replay[0]
        point["weather"] = dict(rainfall=1)
        self.assertIn("reason", optimise(self.replay, 4, 69, 22))
        point["compound"] = "INTERMEDIATE"
        plan = optimise(self.replay, 4, 69, 22)
        self.assertTrue(plan["extrapolated"])
        self.assertFalse(plan["stops"])
        self.assertEqual(plan["best_pit_compound"], "INTERMEDIATE")
        self.assertIn("reason", optimise(self.replay, 4, 5, 22))
        point["compound"] = "WET"
        self.assertIn("reason", optimise(self.replay, 4, 69, 22))

    def test_against_exhaustive_search(self):
        for finish, loss in itertools.product((6, 10, 15), (0, 0.1, 22)):
            plan = optimise(self.replay, 4, finish, loss)
            candidates = []
            for count in (1, 2):
                for stops in itertools.combinations(range(5, finish), count):
                    for compounds in itertools.product(SLICKS, repeat=count):
                        if set(compounds) == {"SOFT"}:
                            continue
                        cost = count * loss + stint_cost("SOFT", 4, stops[0] - 4)
                        for tyre, start, end in zip(compounds, stops, stops[1:] + (finish,)):
                            cost += stint_cost(tyre, 0, end - start)
                        candidates.append((cost, list(zip(stops, compounds))))
            selected = [(s["lap"], s["compound"]) for s in plan["stops"]]
            self.assertAlmostEqual(next(c for c, p in candidates if p == selected), min(candidates)[0])

    @patch("app.routers.strategy.strategy")
    def test_route(self, get_race):
        app = FastAPI()
        app.include_router(router)
        client = TestClient(app)
        get_race.return_value = {"drivers": [{"number": 1, "replay": self.replay + [dict(lap=57)]}]}
        url = "/strategy/2024-03-02/pit?driver=1&lap=4"
        self.assertEqual(client.get(url).json()["finish"], 57)
        self.assertEqual(client.get(url + "&loss=-1").status_code, 422)
        self.assertEqual(client.get(url.replace("driver=1", "driver=9")).status_code, 404)
