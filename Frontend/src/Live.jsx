import { useEffect, useState } from 'react'
import { getBoard } from './api'
import './Live.css'

const colors = { SOFT: '#ff657c', MEDIUM: '#ffdb63', HARD: '#fff', INTERMEDIATE: '#45df9c', WET: '#53baff' }
const labels = { live: 'Live', idle: 'Between races', unconfigured: 'Live access required',
  offline: 'Disconnected', stale: 'Timing delayed', waiting: 'Waiting for laps', finished: 'Finished', replay: 'Replay' }

function lapTime(seconds) {
  return seconds ? Math.floor(seconds / 60) + ':' + (seconds % 60).toFixed(3).padStart(6, '0') : '—'
}

function Detail({ driver, board }) {
  const { weather, plan, forecast } = driver
  let call = 'Waiting for current tyre data'
  if (board.track === 'Finished') call = 'Race finished'
  else if (driver.delayed) call = 'No recent lap for this driver'
  else if (board.track !== 'Green') call = 'Strategy paused · ' + board.track
  else if (!board.finish) call = 'Enter the race distance for pit advice'
  else if (plan?.reason) call = plan.reason
  else if (plan) call = plan.stops.length ? `Box lap ${plan.best_pit_lap} · ${plan.best_pit_compound}` : 'Stay out'
  return <aside className="live-detail">
    <small>#{driver.number} · {driver.team}</small>
    <h2>{driver.name}</h2>
    <div className="live-call">
      <small>Strategy estimate</small><strong>{call}</strong>
      {plan?.window && <>
        <p>{plan.stops.length ? 'Pit window' : 'Alternative stop'} · L{plan.window[0]}–{plan.window[1]}</p>
        <p>Stopping next lap · +{plan.pit_next_gap.toFixed(2)} s</p>
        {plan.extrapolated && <p className="pit-warning">Low confidence · Beyond training ages</p>}
      </>}
    </div>
    <dl>
      <dt>Last completed lap</dt><dd>{driver.lap || '—'}</dd>
      <dt>Last time</dt><dd>{lapTime(driver.last_time)}</dd>
      <dt>Tyre</dt><dd style={{color: colors[driver.compound]}}>{driver.compound ?? '—'}</dd>
      <dt>Set age</dt><dd>{driver.age == null ? '—' : driver.age + ' laps'}</dd>
      <dt>5-lap pace change</dt><dd>{forecast == null ? '—' : (forecast > 0 ? '+' : '') + forecast.toFixed(2) + ' s/lap'}</dd>
      <dt>Track at lap end</dt><dd>{weather ? weather.track_temperature + ' °C' : '—'}</dd>
      <dt>Humidity</dt><dd>{weather ? weather.humidity + '%' : '—'}</dd>
      <dt>Rainfall</dt><dd>{weather ? weather.rainfall ? 'Rain' : 'No rain' : '—'}</dd>
    </dl>
    <small>Positive pace change means slower relative to the field. Estimates assume stable conditions and exclude traffic.</small>
    <h3>Race control</h3>
    {!board.messages.length && <small>No messages yet.</small>}
    {board.messages.map((m, i) => <p key={i} className="live-message">L{m.lap ?? '—'} · {m.text}</p>)}
  </aside>
}

function Timing({ board }) {
  const [number, setNumber] = useState(null)
  const driver = board.drivers.find(d => d.number === number) || board.drivers[0]
  if (!driver) return <p>Waiting for the driver list…</p>
  return <>
    <div className="live-meta">
      <h2>{board.circuit}</h2>
      <b>Lap {board.lap || '—'}{board.finish ? ' / ' + board.finish : ''}</b>
      <span>{board.track}</span>
      <small>Snapshot · {new Date(board.as_of).toLocaleTimeString()}</small>
    </div>
    <div className="live-grid">
      <div className="table-container">
        <table aria-label="Race timing">
          <thead><tr><th>Pos</th><th>Driver</th><th>Gap</th><th>Lap</th><th>Last lap</th><th>Set</th><th>Age</th></tr></thead>
          <tbody>{board.drivers.map(d => <tr key={d.number} className={d === driver ? 'tracked' : ''}
            onClick={() => setNumber(d.number)}>
            <td>{d.position ?? '—'}</td>
            <td><button aria-pressed={driver === d} title={d.name} onClick={() => setNumber(d.number)}>{d.code || d.number}</button></td>
            <td>{d.delayed ? '—' : d.position === 1 ? 'Leader' : typeof d.gap === 'number' ? '+' + d.gap.toFixed(3) : d.gap ?? '—'}</td>
            <td>{d.lap || '—'}</td>
            <td>{d.delayed ? '—' : lapTime(d.last_time)}</td>
            <td style={{color: colors[d.compound]}} title={d.compound}>{d.compound?.[0] ?? '—'}</td>
            <td>{d.age ?? '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <Detail driver={driver} board={board}/>
    </div>
  </>
}

export default function Live({ races, date, setDate }) {
  const [replay, setReplay] = useState(false)
  const [lap, setLap] = useState(10)
  const [running, setRunning] = useState(false)
  const [finish, setFinish] = useState('')
  const [loss, setLoss] = useState(22)
  const [refresh, setRefresh] = useState(0)
  const [response, setResponse] = useState(null)
  const valid = !finish || (Number.isInteger(+finish) && +finish >= 2 && +finish <= 150)
  const path = replay ? date && `/live/replay/${date}?lap=${lap}&loss=${loss}`
    : `/live?loss=${loss}${valid && finish ? '&finish=' + finish : ''}`
  const board = response?.path === path ? response.data : null
  const visible = response?.path.split('?')[0] === path?.split('?')[0] ? response?.data : null

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    let timer
    async function load() {
      let data
      try {
        data = await getBoard(path, controller.signal)
      } catch (err) {
        data = { status: 'offline', detail: err.message || 'Timing connection lost.' }
      }
      if (controller.signal.aborted) return
      setResponse({ path, data })
      if (!replay) timer = setTimeout(load, ['live', 'waiting', 'stale'].includes(data.status) ? 15000 : 60000)
    }
    timer = setTimeout(load, 180)
    return () => { clearTimeout(timer); controller.abort() }
  }, [path, replay, refresh])

  useEffect(() => {
    if (!replay || !running || !board?.finish || board.lap >= board.finish) return
    const timer = setTimeout(() => setLap(board.lap + 1), 3000)
    return () => clearTimeout(timer)
  }, [board, replay, running])

  return <section className="live">
    <div className="live-meta">
      <button className="tab-btn" aria-pressed={!replay} onClick={() => { setReplay(false); setRunning(false) }}>Live feed</button>
      <button className="tab-btn" aria-pressed={replay} onClick={() => setReplay(true)}>Race replay</button>
      <strong role="status" className={board?.status === "live" ? "connected" : ""}>{board ? labels[board.status] : 'Loading timing…'}</strong>
      <button className="tab-btn" onClick={() => setRefresh(v => v + 1)}>Refresh</button>
    </div>
    <div className="live-meta live-settings">
      {replay ? <>
        <select value={date ?? ''} aria-label="Replay race" onChange={e => { setDate(e.target.value); setLap(10); setRunning(false) }}>
          {races.map(r => <option key={r.RoundNumber} value={r.EventDate.slice(0, 10)}>{r.EventName}</option>)}
        </select>
        <button className="tab-btn" disabled={!board?.finish} onClick={() => {
          if (board.lap >= board.finish) { setLap(2); setRunning(true) }
          else setRunning(!running)
        }}>{board?.finish && board.lap >= board.finish ? 'Restart' : running ? 'Pause' : 'Play'}</button>
        <input aria-label="Replay lap" type="range" min="2" max={visible?.finish || 100} value={board?.lap || lap}
          onChange={e => { setRunning(false); setLap(Number(e.target.value)) }}/>
      </> : <label>Race laps <input type="number" min="2" max="150" value={finish} placeholder="Total"
        onChange={e => setFinish(e.target.value)}/></label>}
      <label>Pit loss <input type="number" min="0" max="60" value={loss}
        onChange={e => setLoss(Math.max(0, Math.min(60, Math.round(+e.target.value))))}/> s</label>
    </div>
    <small>{replay ? 'Historical OpenF1 replay · One lap every three seconds during playback.'
      : 'Live feed follows the current Grand Prix regardless of selected season. Checks every 15 seconds during a race, otherwise every minute.'}</small>
    {!replay && !valid && <p>Enter a race distance between 2 and 150 laps.</p>}
    {replay && !date && <p>Select a season with completed races from 2023 onwards.</p>}
    {board?.detail && <div className="live-note">
      <h2>{board.detail}</h2>
      {board.status === 'unconfigured' && <p>Live timing needs an OpenF1 subscription configured on the server.</p>}
      {board.next_race && <p>Next race · {new Date(board.next_race).toLocaleString()}</p>}
      {!replay && <button className="tab-btn" onClick={() => setReplay(true)}>Explore a race replay</button>}
    </div>}
    {visible?.drivers && <Timing key={visible.key} board={visible}/>}
  </section>
}
