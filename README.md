# 🏎️ Apex · Race telemetry

A full-stack Formula 1 dashboard built with **FastAPI, FastF1, SQLite, SQLAlchemy, and React (Vite)**. The project combines F1 race data and telemetry with a web-based dashboard, backed by a REST API and deployed on Render.

## 🌐 Hosted demo

| Service | Link |
|---|---|
| 🚀 **Frontend** | https://fastapi-f1-frontend.onrender.com/ |
| ⚙️ **Backend API** | https://fastapi-f1-lz8j.onrender.com/ |
| 📚 **API Docs** | https://fastapi-f1-lz8j.onrender.com/docs |
| 💻 **GitHub** | https://github.com/RealDarthVader/FASTAPI_F1 |

## ✨ Features

- 🗓️ **Race Calendar** — View F1 season schedules and Grand Prix information.
- 🏁 **Grand Prix Results** — Retrieve race results, podiums, and driver data using FastF1.
- 📊 **F1 Telemetry** — Access Formula 1 session and telemetry data through FastF1.
- ⭐ **Driver Favorites** — Save and manage favorite drivers using SQLite persistence.
- ⚡ **Caching** — Cache expensive FastF1 data requests to reduce repeated downloads and improve response times.
- 🔌 **REST API** — FastAPI backend with automatically generated Swagger/OpenAPI documentation.
- 🖥️ **React Dashboard** — Vite-powered frontend for interacting with the API and viewing F1 data.
- ☁️ **Cloud Deployment** — Frontend and backend deployed as separate Render services.

## 🛠️ Tech Stack

### Backend

- **Python**
- **FastAPI**
- **FastF1**
- **SQLAlchemy**
- **SQLite**
- **Uvicorn**

### Frontend

- **React**
- **Vite**
- **JavaScript**
- **CSS**

### Deployment

- **Render** — Frontend Static Site + Backend Web Service

## 📁 Project Structure

```text
FASTAPI_F1/
│
├── Backend/
│   ├── app/
│   │   ├── database.py       # Database connection and session handling
│   │   ├── main.py           # FastAPI application and CORS configuration
│   │   ├── models.py         # SQLAlchemy database models
│   │   └── routers/          # API route handlers
│   │
│   ├── Dockefile             # Backend container configuration
│   └── requirements.txt      # Python dependencies
│
├── Frontend/
│   ├── src/                  # React application source
│   ├── public/               # Static assets
│   ├── package.json          # Frontend dependencies and scripts
│   ├── vite.config.js        # Vite configuration
│   └── vercel.json           # Frontend deployment configuration
│
├── api/                      # API/deployment-related files
├── requirements.txt          # Project-level Python dependencies
└── README.md
```

## 🚀 Run Locally

### 1. Clone the repository

```bash
git clone https://github.com/RealDarthVader/FASTAPI_F1.git
cd FASTAPI_F1
```

### 2. Start the Backend

```bash
cd Backend
python -m venv venv
```

#### Windows

```bash
venv\Scripts\activate
```

#### macOS / Linux

```bash
source venv/bin/activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Start FastAPI:

```bash
uvicorn app.main:app --reload --port 8000
```

Backend:

```text
http://localhost:8000
```

Swagger documentation:

```text
http://localhost:8000/docs
```

### 3. Start the Frontend

Open a new terminal:

```bash
cd Frontend
npm install
npm run dev
```

Frontend:

```text
http://localhost:5173
```

## 🔌 API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/races/{year}` | Get the race calendar for a season |
| `GET` | `/drivers/{year}/{gp}` | Get race results for a Grand Prix |
| `GET` | `/favorites` | Get saved favorite drivers |
| `POST` | `/favorites` | Add a driver to favorites |
| `DELETE` | `/favorites/{driver_code}` | Remove a favorite driver |
| `GET` | `/docs` | Interactive Swagger API documentation |

### Example Requests

Get the 2026 F1 calendar:

```http
GET /races/2026
```

Get race results:

```http
GET /drivers/2026/Belgian
```

## ⚡ FastF1 & Caching

FastF1 provides access to Formula 1 timing, session, telemetry, and race data. Some FastF1 operations can require significant data loading, so the backend uses caching to avoid repeatedly downloading the same information.

This makes repeated API requests more efficient during dashboard usage and development.

## 🗄️ Data Persistence

The application uses **SQLite** with **SQLAlchemy** for local persistence.

The database layer handles database connections and sessions, while SQLAlchemy models define persistent entities such as favorite drivers.

## ☁️ Deployment

The application is deployed as two services on Render:

```text
                         ┌──────────────────────────┐
                         │       React + Vite       │
                         │        Frontend          │
                         └────────────┬─────────────┘
                                      │
                                      │ REST API
                                      ▼
                         ┌──────────────────────────┐
                         │         FastAPI          │
                         │         Backend          │
                         └──────────┬───────┬───────┘
                                    │       │
                             ┌──────┘       └──────┐
                             ▼                     ▼
                     ┌──────────────┐      ┌──────────────┐
                     │    FastF1    │      │    SQLite    │
                     │  F1 Dataset  │      │  Persistence │
                     └──────────────┘      └──────────────┘
```

### Production Services

**Frontend**

https://fastapi-f1-frontend.onrender.com/

**Backend**

https://fastapi-f1-lz8j.onrender.com/

**Swagger API Docs**

https://fastapi-f1-lz8j.onrender.com/docs

## 📄 License

This project is open-source. A license file can be added to the repository if you intend to distribute the project formally.

---


## Tyre strategy replay

Start both development servers as described above and open
[Tyre Strategy](http://localhost:5173/#strategy). The default example is
São Paulo 2024, car 1. Choose another completed race from 2023 onwards
or select a driver and scrub through their laps. Each segment represents
one recorded set, including changes during race suspensions.

The API route `GET /strategy/2024-11-03` matches the calendar date to a race
in [OpenF1](https://openf1.org/). It caches the latest 12 requested races in
memory. The alternative is a real different stint plan covering the same
distance, selected by median absolute lap time gap over at least 10 shared
filtered laps.

The experimental nearest-neighbour regression estimates seconds relative
to each lap's field median. It considers up to 15 samples within three laps
and six laps of tyre age, favouring the selected car and excluding its
target lap. Each estimate needs five samples across two cars. Filtering
removes opening laps, out laps, final laps of sets and large pace outliers.
Later laps are included, so this is retrospective. Estimates can reflect
car performance, traffic and changing conditions. The model has no
validated forecast accuracy and does not optimise pit timing.

Run `python -m unittest test_strategy` inside Backend. Vite development uses
localhost port 8000. Set `VITE_API_BASE_URL` before building to override
the production Render URL. Deploy the updated backend before the frontend.

## XGBoost tyre degradation forecast

In Tyre Strategy, click **See forecast at lap 4** in the default replay or
move the slider to a later lap. Each replay entry includes a nullable
`degradation` with `predicted` and `observed` changes in seconds per lap.
Positive means losing pace relative to the field. Observations require
five further usable laps on the same set.

The regression target is the median driver gap to the field on laps
n+3 through n+5 minus the median gap on n-2 through n. Inputs include
compound, age, lap, field pace and the driver's recent and stint pace
through n. Set boundaries, missing laps and large outliers limit coverage.
This is a proxy for degradation. Traffic, rain, safety cars and changes in
other drivers' tyres can also affect the target. It cannot isolate wear or
predict a pit stop. Comparisons overlap and are not independent trials.

The bundled booster trained on 13,190 windows from 2023. On 15,097 supported
windows in 2024, mean absolute error was 0.397 s/lap versus 0.456 for
unchanged relative pace. Full wets had only six training windows, below
the 100-window threshold. See [validation results](Backend/app/degradation.json)
for compound scores and race IDs.

To reproduce, install the backend requirements and run
`python train_degradation.py` from Backend. It downloads OpenF1 data into
the ignored local cache, trains and writes the booster and metrics.
Restart the API after retraining. Run `python -m unittest` for offline tests.

## Weather-aware predictions

The replay uses the latest complete OpenF1 reading at or before each car's
lap finish, with a three-minute freshness limit. Rainfall is a binary flag.
The ten-minute percentage is the share of readings reporting rain, not a
rain probability or measurement of standing water. Compound comparisons
require matching rain status and weight differences in track temperature,
humidity and recent rain. Missing weather falls back to timing alone.

The second XGBoost model adds the rain flag, recent rain fraction, track
temperature (°C) and humidity (%). It learned splits on recent rain,
temperature and humidity. The instantaneous flag only affected the
compound filter directly. Tree depth was selected by four-fold validation
grouped by race within 2023. The training command above builds both models.

Across 15,097 supported 2024 windows, the weather model had mean absolute
error of 0.3999 s/lap versus 0.3967 for timing alone. Across the 747 windows
with rain reported, the figures were 0.4657 and 0.4503 respectively.
The weather forecast remains experimental. Only 198 training examples
used intermediates. See [weather evaluation](Backend/app/weather_degradation.json).

The strategy endpoint adds per-lap `weather`, a `weather_aware` flag inside
each forecast, a `timing_only` comparison when both models run, and
`weather_validation` for the dashboard. Refresh to retry missing weather.

## Pit strategy simulator

Open Tyre Strategy, select a driver and lap, then adjust the time lost per
stop. The API example for Verstappen after lap 4 in Bahrain is
`GET /strategy/2024-03-02/pit?driver=1&lap=4&loss=22&require_two=true`.

The optimiser searches zero, one and two remaining stops through the
recorded race distance. The first possible stop is at the end of the next
lap. Dynamic programming reuses the best remaining fresh-tyre plan for
each distance. Costs combine an adjustable 22-second default loss per stop,
linear compound and age costs fitted on 2023 field-relative laps, and a
five-lap correction on the current set from the XGBoost forecast when
available. Reported gaps are simulated seconds relative to the fastest
allowed plan. The window covers consecutive first stops within one second
of the best stopping plan with the same compound sequence.

The optional two-compound constraint applies to slick-only runs. The model
assumes stable conditions, unlimited fresh sets, and a full-distance finish.
It does not simulate traffic, failures, red flags, safety cars or drying
tracks. It compares intermediate sets separately and declines full wets
and rain-on-slicks transitions. A warning marks extrapolation beyond the
training ages. Recorded set changes may include changes under suspension.

From Backend run `python train_pit_costs.py` to refit coefficients and
`python backtest_pit.py` to reproduce the 2024 comparison. Starting on lap 4
with 22 seconds lost per stop, 109 of 380 comparable first changes fell in
the window, with a median absolute gap of 12 laps. The comparison excludes
36 no-stop projections, 2 unavailable plans and 14 missing subsequent sets.
These are historical agreements, not proof that a plan would save time.

For offline tests install `httpx` alongside the backend dependencies and
run `python -m unittest`.

## What-if race simulation

In Tyre Strategy, choose a driver and lap, then edit the remaining set
changes in **What-if race simulation**. The editor starts with recorded
changes. Add or remove stops, change laps and slick compounds, copy the
Phase 4 plan or reset to the recorded plan. Moving the race lap or changing
driver resets the editor. The gap chart has its own inspection slider.

Example request to `POST /strategy/2024-11-03/simulate`

```json
{
  "driver": 1,
  "lap": 4,
  "loss": 22,
  "require_two": true,
  "free_restarts": true,
  "stops": [{"lap": 35, "compound": "INTERMEDIATE"}]
}
```

A change at the end of lap 35 starts the new set on lap 36. Provide zero
to twelve strictly increasing changes, starting no earlier than the end of
the selected lap. Keep the recorded transitions between slicks and
intermediates. Full wet periods are unsupported.

The simulator scores the recorded and edited plans with the same tyre
curves and five-lap correction. Matching stops retain the recorded tyre
age. New ones assume fresh sets. The cumulative gap starts at zero on
the selected lap. A negative final delta means the custom plan was faster
in the simulation. A Phase 4 comparison is available for compatible
full-distance runs and uses the same costs as the custom plan.

By default, five or more drivers taking over five minutes on the same lap
suggest a suspension. Changes immediately before that lap cost zero in all
compared plans. This heuristic can be disabled. Phase 4 itself optimises
with constant pit loss, so its plan can rank differently when rescored.

The finish estimate adds the simulated delta to the driver's OpenF1 race
duration and holds all other full-distance finishers fixed. Traffic,
overtaking, penalties from hypothetical moves and field compression are
not simulated. Missing results, retirements and lapped runs can still show
time gaps through the end of the driver's recorded distance. The estimated
position is a scenario comparison, not a predicted classification.

## Replay dashboard

Open [Race replay](http://localhost:5173/#replay). The default is São Paulo
2024, lap 18. Choose the season and event using the header controls.
Historical replays cover completed races from 2023 onwards using public
OpenF1 data. No subscription or account is required.

Select two drivers by clicking their names. Play, pause or step through laps.
At 1× playback advances one lap every three seconds plus retrieval time.
The map uses an archived flying lap and colours each sector for the quicker
driver. The gap beside each lap time compares the two drivers on that lap.

The speed overlay and cumulative delta share a normalised distance axis.
The API integrates speed samples and interpolates each lap at 301 evenly
spaced points. Intermediate deltas are estimates. The finish delta uses
the recorded lap durations. Hover over the trace for speed and time gaps.
A negative delta means the red driver is ahead on that lap. The bars
report the fraction of sampled time spent braking, at 98% throttle or
more without braking, or in the remaining partial-throttle/coasting state.

Expand the timing tower for pit advice, race control and the link to
strategy analysis. The replay samples 45 seconds after the first recorded
completion of each lap. Incomplete telemetry may prevent a comparison.

- `GET /replay/2024-11-03/telemetry?driver=1&lap=18` returns sampled speeds and elapsed times.
- `GET /replay/2024-11-03?lap=18&loss=22` returns the timing board.
- `GET /replay/2024-11-03/circuit` returns the circuit path.
- Run `python -m unittest test_replay` inside Backend for offline checks.

Install frontend dependencies with `npm ci` to include the bundled fonts.
Deploy the frontend and API together because the replay routes have moved.
