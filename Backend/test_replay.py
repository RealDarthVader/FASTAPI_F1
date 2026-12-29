import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.board import board
from app.routers import replay

NOW = datetime(2024, 11, 3, 15, 10, tzinfo=timezone.utc)
KEY = 9636


def at(minute):
    return f"2024-11-03T15:{minute:02}:00+00:00"


def fixture():
    return dict(
        drivers=[dict(driver_number=i, name_acronym=f"D{i}") for i in range(1, 7)],
        position=[dict(date=at(3), driver_number=i, position=i) for i in range(1, 7)],
        intervals=[dict(date=at(8), driver_number=2, gap_to_leader=1.4)],
        laps=[dict(driver_number=i, lap_number=n, date_start=at(n), lap_duration=60)
              for n in range(2, 13) for i in range(1, 7)],
        stints=[dict(driver_number=i, lap_start=1, lap_end=None, compound="MEDIUM",
                     tyre_age_at_start=0) for i in range(1, 7)],
        race_control=[dict(date=at(1), message="SESSION STARTED")], weather=[])


class BoardTest(unittest.TestCase):
    def test_future_data_excluded(self):
        data = fixture()
        data["race_control"].append(dict(date=at(11), scope="Track", flag="RED"))
        data["position"].append(dict(date=at(12), position=1, driver_number=2))
        data["stints"].append(dict(driver_number=1, lap_start=11, compound="SOFT"))
        view = board(data, NOW.timestamp(), 60, 22)
        self.assertEqual(view["lap"], 9)
        self.assertEqual(view["track"], "Green")
        leader, second = view["drivers"][:2]
        self.assertEqual(leader["compound"], "MEDIUM")
        self.assertEqual(leader["age"], 9)
        self.assertEqual(max(leader["times"]), 9)
        self.assertEqual(leader["progress"], 0)
        self.assertIsNotNone(leader["forecast"])
        self.assertTrue(leader["plan"]["change_required"])
        self.assertEqual(second["position"], 2)
        self.assertEqual(second["gap"], 1.4)

    def test_cautions_and_stale_laps(self):
        for notice in (dict(scope="Track", flag="RED"), dict(category="SafetyCar", message="SAFETY CAR DEPLOYED"),
                       dict(message="SESSION FINISHED")):
            data = fixture()
            data["race_control"].append(dict(date=at(9), **notice))
            driver = board(data, NOW.timestamp(), 60, 22)["drivers"][0]
            self.assertIsNone(driver["plan"])
            self.assertIsNone(driver["forecast"])
        delayed = board(fixture(), NOW.timestamp() + 500, 60, 22)["drivers"][0]
        self.assertTrue(delayed["delayed"])
        self.assertIsNone(delayed["plan"])

    def test_distance_required_for_plan(self):
        self.assertIsNone(board(fixture(), NOW.timestamp(), None, 22)["drivers"][0]["plan"])


class ReplayTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(replay.router)
        self.client = TestClient(app)

    @patch("app.routers.replay.archive")
    @patch("app.routers.replay.sessions")
    def test_replay_route(self, sessions, archive):
        sessions.return_value = [dict(date_start=at(0), session_key=KEY, circuit_short_name="Interlagos")]
        data = fixture()
        for stint in data["stints"]:
            stint["lap_end"] = 12
        archive.return_value = data
        response = self.client.get("/replay/2024-11-03?lap=6").json()
        self.assertEqual(response["status"], "replay")
        self.assertEqual(response["lap"], 6)
        self.assertEqual(response["finish"], 12)

    def test_removed_feed(self):
        self.assertEqual(self.client.get("/live").status_code, 404)

    @patch("app.routers.replay.fetch")
    @patch("app.routers.replay.race_data")
    def test_circuit(self, race_data, fetch):
        self.addCleanup(replay.geometry.cache_clear)
        race_data.return_value = ([], [], [dict(date_start=at(2), lap_number=2, driver_number=1,
                                                lap_duration=100, duration_sector_1=20,
                                                duration_sector_2=50, duration_sector_3=30)])
        fetch.return_value = [dict(date=f"2024-11-03T15:{2+i//60:02}:{i%60:02}+00:00",
                                   x=i, y=5) for i in range(100)]
        trace = replay.geometry(KEY)
        self.assertEqual(trace["sectors"], [0.2, 0.7])
        self.assertEqual(trace["points"][-1], [0.99, 99, -5])
