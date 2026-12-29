import { useState, useEffect } from 'react';
import './App.css';
import Strategy from './Strategy';
import Live from './Live';
import { getSchedule, getDriverResults, getFavorites, addFavorite, deleteFavorite } from './api';

export default function App() {
  const [activeTab, setActiveTab] = useState(location.hash === '#live' ? 'live' : location.hash === '#strategy' ? 'strategy' : 'races');
  const [selectedYear, setSelectedYear] = useState(2024);
  const [schedule, setSchedule] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedGp, setSelectedGp] = useState('Monaco');

  const [raceDate, setRaceDate] = useState('2024-11-03');
  const [scheduleError, setScheduleError] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const eligible = schedule.filter(r => selectedYear >= 2023 && r.EventDate.slice(0, 10) < today);
  const strategyDate = eligible.find(r => r.EventDate.startsWith(raceDate))?.EventDate.slice(0, 10)
    || eligible[0]?.EventDate.slice(0, 10);
  const currentYear = new Date().getFullYear();
  useEffect(() => {
    const hash = ['live', 'strategy'].includes(activeTab) ? '#' + activeTab : '';
    history.replaceState(history.state, '', location.pathname + location.search + hash);
  }, [activeTab]);
  const availableYears = Array.from(
    { length: currentYear - 1950 + 1 },
    (_, i) => currentYear - i
  );

 useEffect(() => {
    let isMounted = true;

    const loadData = async () => {
      try {
        setLoading(true);
        const [schedData, favsData] = await Promise.all([
          getSchedule(selectedYear),
          getFavorites().catch(() => []),
        ]);
        if (isMounted) {
          setSchedule(schedData || []);
          setFavorites(favsData || []);
        }
      } catch (err) {
        if (isMounted) setScheduleError(true);
        console.error(err);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

   
    loadData();

    return () => {
      isMounted = false;
    };
  }, [selectedYear]);

  const loadDriverResults = async (gp, year = selectedYear) => {
    try {
      setLoading(true);
      setSelectedGp(gp);
      const data = await getDriverResults(year, gp);
      setDrivers(data || []);
    } catch (err) {
      console.error("Error fetching driver results:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleFavorite = async (driver) => {
    const isFav = favorites.find(
      (f) => f.driver_code === driver.DriverNumber || f.driver_name === driver.BroadcastName
    );
    try {
      if (isFav) {
        await deleteFavorite(isFav.driver_code);
        setFavorites(favorites.filter((f) => f.id !== isFav.id));
      } else {
        const saved = await addFavorite({
          driver_code: driver.DriverNumber,
          driver_name: driver.BroadcastName,
          team_name: driver.TeamName,
          user_notes: `Saved from ${selectedGp} GP (${selectedYear})`,
        });
        setFavorites([...favorites, saved]);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="dashboard-container">
      <header className="header">
        <div>
          <h1>🏎️ FastF1 Live Dashboard</h1>
          <span className="badge">FastAPI + React</span>
        </div>

        {/* Season Selector Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
          <label style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Season:</label>
          <select
            value={selectedYear}
            onChange={(e) => {
              setSchedule([]);
              setScheduleError(false);
              setDrivers([]);
              setSelectedYear(Number(e.target.value));
              if (activeTab === 'drivers') setActiveTab('races');
            }}
            style={{
              backgroundColor: 'var(--card-bg)',
              color: 'var(--text-main)',
              border: '1px solid var(--border-color)',
              padding: '0.5rem 1rem',
              borderRadius: '6px',
              fontSize: '1rem',
              cursor: 'pointer',
            }}
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr} Season
              </option>
            ))}
          </select>
        </div>
      </header>

      <div className="tabs">
        <button
          className={`tab-btn ${activeTab === 'races' ? 'active' : ''}`}
          onClick={() => setActiveTab('races')}
        >
          {selectedYear} Race Calendar
        </button>
        <button
          className={`tab-btn ${activeTab === 'drivers' ? 'active' : ''}`}
          onClick={() => setActiveTab('drivers')}
        >
          Race Results ({selectedGp})
        </button>
        <button className={`tab-btn ${activeTab === 'live' ? 'active' : ''}`}
          onClick={() => setActiveTab('live')}>Live Strategy</button>
        <button className={`tab-btn ${activeTab === 'strategy' ? 'active' : ''}`}
          onClick={() => setActiveTab('strategy')}>Tyre Strategy</button>
        <button
          className={`tab-btn ${activeTab === 'favorites' ? 'active' : ''}`}
          onClick={() => setActiveTab('favorites')}
        >
          Saved Favorites ({favorites.length})
        </button>
      </div>

      {loading && <p>Loading data from FastAPI backend...</p>}

      {scheduleError && <p role="alert">Calendar unavailable. Refresh to try again.</p>}
      {activeTab === 'live' && <Live races={eligible} date={strategyDate} setDate={setRaceDate} />}
      {activeTab === 'strategy' && strategyDate && (
        <div className="strategy-view">
          <select aria-label="Grand Prix" value={strategyDate} onChange={e => setRaceDate(e.target.value)}>
            {eligible.map(r => <option key={r.RoundNumber} value={r.EventDate.slice(0, 10)}>
              R{r.RoundNumber} · {r.EventName}{r.Country === 'Brazil' ? ' (Interlagos)' : ''}
            </option>)}
          </select>
          <Strategy key={strategyDate} date={strategyDate} />
        </div>
      )}
      {activeTab === 'strategy' && !strategyDate && !loading && !scheduleError &&
        <p>Choose a season with completed races from 2023 onwards.</p>}

      {activeTab === 'races' && (
        <div className="grid-cards">
          {schedule.map((race) => (
            <div key={race.RoundNumber} className="card">
              <span className="badge">Round {race.RoundNumber}</span>
              <h3>{race.EventName}</h3>
              <p style={{ color: 'var(--text-muted)' }}>
                📍 {race.Location}, {race.Country}
              </p>
              <p style={{ fontSize: '0.9rem' }}>
                📅 {race.EventDate.split(' ')[0]}
              </p>
              <button
                className="btn-fav"
                onClick={() => {
                  loadDriverResults(race.Location, selectedYear);
                  setActiveTab('drivers');
                }}
              >
                View Results
              </button>
              {eligible.includes(race) && <button className="tab-btn strategy-link" onClick={() => {
                setRaceDate(race.EventDate.slice(0, 10));
                setActiveTab('strategy');
                window.scrollTo(0, 0);
              }}>Tyre Strategy</button>}
            </div>
          ))}
        </div>
      )}

      {activeTab === 'drivers' && (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Pos</th>
                <th>No.</th>
                <th>Driver</th>
                <th>Team</th>
                <th>Points</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {drivers.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center' }}>
                    No results loaded yet. Select a race from the calendar!
                  </td>
                </tr>
              ) : (
                drivers.map((d) => (
                  <tr key={d.DriverNumber}>
                    <td>
                      <strong>P{d.Position || 'DNF'}</strong>
                    </td>
                    <td>{d.DriverNumber}</td>
                    <td>{d.BroadcastName}</td>
                    <td>{d.TeamName}</td>
                    <td>{d.Points}</td>
                    <td>
                      <button
                        className="btn-fav"
                        onClick={() => handleToggleFavorite(d)}
                      >
                        {favorites.some((f) => f.driver_code === d.DriverNumber)
                          ? '★ Favorited'
                          : '☆ Save'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'favorites' && (
        <div className="grid-cards">
          {favorites.length === 0 ? (
            <p>No favorites added yet. Go to Results and star a driver!</p>
          ) : (
            favorites.map((fav) => (
              <div key={fav.id} className="card">
                <h3>
                  {fav.driver_name} (#{fav.driver_code})
                </h3>
                <p style={{ color: 'var(--text-muted)' }}>🏎️ {fav.team_name}</p>
                <p style={{ fontSize: '0.85rem' }}>
                  📝 {fav.user_notes || 'No notes'}
                </p>
                <button
                  className="btn-fav"
                  style={{ borderColor: '#ef4444', color: '#ef4444' }}
                  onClick={async () => {
                    await deleteFavorite(fav.driver_code);
                    setFavorites(favorites.filter((f) => f.id !== fav.id));
                  }}
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
