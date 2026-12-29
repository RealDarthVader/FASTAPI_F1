import os
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock, patch

import requests
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.board import board
from app.routers import live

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


class FeedTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(live.router)
        self.client = TestClient(app)
        for name, value in [("_cached", None), ("_access", None), ("_until", 0), ("_expiry", 0)]:
            self.enterContext(patch.object(live, name, value))
        self.enterContext(patch.dict(os.environ, {}, clear=True))

    def test_unconfigured(self):
        self.assertEqual(self.client.get("/live").json()["status"], "unconfigured")

    @patch("app.routers.live.requests.post")
    def test_token_reuse_and_renewal(self, post):
        os.environ.update(OPENF1_USERNAME="example", OPENF1_PASSWORD="test-only")
        post.return_value.json.side_effect = [
            dict(access_token="first", expires_in=3600),
            dict(access_token="second", expires_in=3600),
        ]
        self.assertEqual(live.bearer(), "first")
        self.assertEqual(live.bearer(), "first")
        live._expiry = 0
        self.assertEqual(live.bearer(), "second")
        self.assertEqual(post.call_count, 2)

    @patch("app.routers.live.requests.get")
    def test_authenticated_poll(self, get):
        os.environ["OPENF1_TOKEN"] = "test-only"
        data = fixture()
        data["sessions"] = [dict(date_start=at(0), date_end=at(59), session_key=KEY,
                                 circuit_short_name="Interlagos")]

        def reply(url, **kwargs):
            self.assertEqual(kwargs["headers"]["Authorization"], "Bearer test-only")
            response = Mock()
            response.json.return_value = data[url.split("/")[-1]]
            return response

        get.side_effect = reply
        snapshot = live.poll(NOW)
        self.assertEqual(snapshot["status"], "live")
        self.assertNotIn("test-only", str(snapshot))
        data["sessions"] = []
        self.assertEqual(live.poll(NOW)["status"], "idle")

    @patch("app.routers.live.poll")
    def test_refresh_and_cache(self, poll):
        poll.return_value = dict(status="live", data=fixture(), cutoff=NOW.timestamp(),
                                 key=KEY, circuit="Interlagos")
        self.assertEqual(self.client.get("/live?finish=60").json()["lap"], 9)
        self.assertEqual(self.client.get("/live?loss=12").json()["loss"], 12)
        self.assertEqual(poll.call_count, 1)
        live._until = 0
        poll.return_value["cutoff"] += 60
        self.assertEqual(self.client.get("/live").json()["lap"], 10)
        self.assertEqual(poll.call_count, 2)

    @patch("app.routers.live.poll")
    def test_auth_and_rate_errors(self, poll):
        for code in (401, 403, 429):
            live._until = 0
            poll.side_effect = requests.HTTPError("private", response=Mock(status_code=code))
            response = self.client.get("/live")
            self.assertEqual(response.json()["status"], "offline")
            self.assertNotIn("private", response.text)

    @patch("app.routers.live.archive")
    @patch("app.routers.live.sessions")
    def test_replay_route(self, sessions, archive):
        sessions.return_value = [dict(date_start=at(0), session_key=KEY, circuit_short_name="Interlagos")]
        data = fixture()
        for stint in data["stints"]:
            stint["lap_end"] = 12
        archive.return_value = data
        response = self.client.get("/live/replay/2024-11-03?lap=6").json()
        self.assertEqual(response["status"], "replay")
        self.assertEqual(response["lap"], 6)
        self.assertEqual(response["finish"], 12)
