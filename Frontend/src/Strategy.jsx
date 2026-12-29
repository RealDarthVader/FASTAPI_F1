import { useEffect, useState } from 'react'
import PitPlanner from './PitPlanner'
import { getStrategy } from './api'

const colors = {
  SOFT: '#ff6477', MEDIUM: '#ffdc59', HARD: '#eef2ff',
  INTERMEDIATE: '#49dc98', WET: '#53baff', UNKNOWN: '#94a3b8',
}

function Conditions({ weather }) {
  if (!weather) return <small>No recent weather reading. Estimates use timing data alone.</small>
  return (
    <div className="conditions" aria-label="Weather at lap end">
      <div>Rainfall<strong>{weather.rainfall ? 'Raining' : 'No rain'}</strong></div>
      <div>Track<strong>{weather.track_temperature.toFixed(1)} °C</strong></div>
      <div>Humidity<strong>{weather.humidity.toFixed(0)}%</strong></div>
      <div>Rain readings · 10 min<strong>{Math.round(weather.rain_fraction_10m * 100)}%</strong></div>
    </div>
  )
}

function Degradation({ replay, index, setIndex, training, metrics }) {
  const { lap, degradation } = replay[index]
  const next = replay.findIndex((row, i) => i > index && row.degradation)
  const series = degradation?.weather_aware
    ? [['predicted', 'Weather'], ['timing_only', 'Timing only'], ['observed', 'Observed']]
    : [['predicted', 'Forecast'], ['observed', 'Observed']]
  const scale = Math.max(.5, ...series.map(([key]) => Math.abs(degradation?.[key] ?? 0)))
  return (
    <section className="degradation" aria-label="Tyre degradation forecast">
      <div className="strategy-head">
        <h3>Five-lap tyre degradation</h3>
        <span className="badge">XGBoost{degradation && (degradation.weather_aware ? ' · Weather + timing' : ' · Timing only')}{training && ' · Training race'}</span>
      </div>
      {degradation ? <>
        <p>After lap {lap} · If this set stays on through lap {lap + 5}</p>
        {series.map(([key, label]) => {
          const value = degradation[key]
          if (value == null) return <small key={key}>No uninterrupted five-lap comparison on this set.</small>
          const width = Math.abs(value) * 50 / scale
          return <div className="delta-row" key={key}>
            <span>{label}</span>
            <div className="delta-track" aria-hidden="true">
              <span style={{ left: (value < 0 ? 50 - width : 50) + '%', width: width + '%',
                background: value > 0 ? '#ffb461' : '#49dc98' }} />
            </div>
            <strong>{value > 0 ? '+' : ''}{value.toFixed(2)} s/lap</strong>
          </div>
        })}
        <small>Positive values mean slower pace relative to the field. Traffic and weather can
          also affect pace. Physical tyre wear is not measured.</small>
        {metrics?.mae_seconds != null && <small>2024 mean absolute error on this compound ·
          {' '}{metrics.mae_seconds.toFixed(2)} s/lap vs
          {' '}{(metrics.phase2_mae_seconds ?? metrics.unchanged_mae_seconds).toFixed(2)} s/lap
          {' '}{metrics.phase2_mae_seconds != null ? 'using timing alone' : 'assuming unchanged pace'}
          {' '}({metrics.windows} comparisons).</small>}
      </> : <>
        <p>{metrics?.training_windows < 100
          ? 'Too few training laps on this compound for a forecast.'
          : 'No forecast here. The model needs three consecutive usable laps on this set, excludes in and out laps, and needs five laps left in the race.'}</p>
        {next >= 0 && <button className="tab-btn" onClick={() => setIndex(next)}>
          See forecast at lap {replay[next].lap} →
        </button>}
      </>}
    </section>
  )
}

function Analysis({ data, training, date, focus }) {
  const [number, setNumber] = useState(data.drivers.find(d => d.number === focus.driver)?.number ?? data.drivers[0].number)
  const driver = data.drivers.find(d => d.number === number)
  const alternative = data.drivers.find(d => d.number === driver.alternative)
  const { replay, stints } = driver
  const [index, setIndex] = useState(() => Math.max(0, replay.findIndex(r => r.lap === focus.lap)))
  const { lap, estimates, age, compound, weather, degradation } = replay[index]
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
      <Conditions weather={weather} />
      <div className="strategy-layout">
      <PitPlanner date={date} driver={number} lap={lap} stints={stints} />
      <div className="insights">
      <Degradation replay={replay} index={index} setIndex={setIndex} training={training}
        metrics={(degradation?.weather_aware ? data.weather_validation : data.validation)?.[compound]} />
      <h3>Estimated pace at the same tyre age</h3>
      {estimates.length > 1 && estimates[0].delta < estimates[1].delta
        ? <p>Quickest estimate on lap {lap} · <strong>{estimates[0].compound}</strong></p>
        : <p>{estimates.length > 1 ? 'Tied estimates.' : 'Too few comparable laps to recommend one compound over another.'}</p>}
      {estimates.map(e => <div className="pace" key={e.compound}>
        <strong style={{color: colors[e.compound]}}>{e.compound}</strong>
        <span>{e.samples} samples</span>
        <b>{e.delta > 0 ? '+' : ''}{e.delta.toFixed(2)} s vs field</b>
      </div>)}
      <small>{weather && 'Only laps with matching rainfall are compared. Similar track temperature, humidity and recent rain get more weight. '}
        Lower is faster. The nearest-neighbour model uses OpenF1 laps before and after this point,
        favouring this driver. Traffic, weather and safety cars can skew estimates. Pit loss is excluded.</small>
      </div></div>
    </section>
  )
}

export default function Strategy({ date, focus }) {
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
  return data ? <Analysis focus={focus} date={date} data={data} training={date.startsWith('2023')} /> : <p role="status">Loading stints and comparing lap times…</p>
}
