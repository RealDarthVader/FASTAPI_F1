import { useEffect, useState } from 'react'
import { getStrategy } from './api'

const colors = {
  SOFT: '#ff6477', MEDIUM: '#ffdc59', HARD: '#eef2ff',
  INTERMEDIATE: '#49dc98', WET: '#53baff', UNKNOWN: '#94a3b8',
}

function Replay({ data }) {
  const [number, setNumber] = useState(data.drivers[0].number)
  const [index, setIndex] = useState(0)
  const driver = data.drivers.find(d => d.number === number)
  const alternative = data.drivers.find(d => d.number === driver.alternative)
  const { replay, stints } = driver
  const { lap, estimates, age, compound } = replay[index]
  const last = replay.at(-1).lap

  return (
    <section className="strategy card">
      <div className="strategy-head">
        <div><small>{data.circuit} · Race replay</small><h2>{driver.team}</h2></div>
        <select aria-label="Driver" value={number} onChange={event => {
          setNumber(Number(event.target.value))
          setIndex(0)
        }}>
          {data.drivers.map(d => <option key={d.number} value={d.number}>#{d.number} · {d.name}</option>)}
        </select>
      </div>
      <h3>Recorded tyre sets</h3>
      <div className="stint-track" style={{ gridTemplateColumns: `repeat(${last}, 1fr)` }}>
        {stints.map((s, i) => <span key={i} style={{
          gridColumn: `${s.start} / ${s.end + 1}`, background: colors[s.compound] || colors.UNKNOWN,
        }} />)}
      </div>
      <div className="stint-list">
        {stints.map((s, i) => <button key={i} onClick={() => setIndex(replay.findIndex(r => r.lap === s.start))}
          aria-pressed={lap >= s.start && lap <= s.end}>
          <b style={{color: colors[s.compound]}}> {s.compound}</b> · Laps {s.start}–{s.end}
        </button>)}
      </div>
      {alternative && <aside className="alternative">
        <strong>Alternative used by {alternative.name}</strong>
        <p>{alternative.stints.map(s => `${s.compound} · ${s.start}–${s.end}`).join(' → ')}</p>
        <small>Closest lap pace among drivers covering the same distance with a different plan.
          This comparison does not predict a time saving.</small>
      </aside>}
      <div className="strategy-head">
        <strong>Lap {lap} / {last}</strong>
        <span>{compound} · {age == null ? 'Age unknown' : `${age} laps on set at lap start`}</span>
      </div>
      <input type="range" aria-label="Race lap" value={index} min="0" max={replay.length - 1}
        onChange={e => setIndex(Number(e.target.value))} />
      <h3>Estimated pace at the same tyre age</h3>
      {estimates.length > 1 && estimates[0].delta < estimates[1].delta
        ? <p>Quickest estimate on lap {lap} · <strong>{estimates[0].compound}</strong></p>
        : <p>{estimates.length > 1 ? 'Tied estimates.' : 'Too few comparable laps to recommend one compound over another.'}</p>}
      {estimates.map(e => <div className="pace" key={e.compound}>
        <strong style={{color: colors[e.compound]}}>{e.compound}</strong>
        <span>{e.samples} samples</span>
        <b>{e.delta > 0 ? '+' : ''}{e.delta.toFixed(2)} s vs field</b>
      </div>)}
      <small>Lower is faster. The nearest-neighbour model uses OpenF1 laps before and after this point,
        favouring this driver. Traffic, weather and safety cars can skew estimates. Pit loss is excluded.</small>
    </section>
  )
}

export default function Strategy({ date }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    getStrategy(date, controller.signal).then(setData).catch(err => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [date, retry])

  if (error) return <p role="alert">{error} <button className="tab-btn" onClick={() => {
    setError('')
    setRetry(retry + 1)
  }}>Retry</button></p>
  return data ? <Replay data={data} /> : <p role="status">Loading stints and comparing lap times…</p>
}
