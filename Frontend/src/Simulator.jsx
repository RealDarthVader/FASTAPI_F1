import { useEffect, useState } from 'react'
import { simulateRace } from './api'

const slicks = ['SOFT', 'MEDIUM', 'HARD']
const signed = value => (value > 0 ? '+' : '') + value.toFixed(2) + ' s'

function clock(seconds) {
  const ms = Math.round(seconds * 1000)
  return [Math.floor(ms / 3600000), String(Math.floor(ms / 60000) % 60).padStart(2, '0'),
    ((ms % 60000) / 1000).toFixed(3).padStart(6, '0')].join(':')
}

function GapChart({ gaps, lap }) {
  const [cursor, setCursor] = useState(gaps.length - 1)
  const bound = Math.max(.1, ...gaps.map(Math.abs))
  const x = i => i * 600 / (gaps.length - 1)
  const y = gap => 60 + gap * 52 / bound
  return <div className="gap-chart">
    <div className="strategy-head"><b>Gap to recorded strategy</b>
      <span>Lap {lap + cursor} · {signed(gaps[cursor])}</span></div>
    <svg viewBox="0 0 600 120" role="img" aria-label="Cumulative time difference, faster above zero">
      <path d="M0 60H600" stroke="#64748b" strokeDasharray="4 5"/>
      <polyline fill="none" stroke="#53baff" strokeWidth="3" strokeLinejoin="round"
        points={gaps.map((gap, i) => [x(i), y(gap)].join(',')).join(' ')}/>
      <path d={`M${x(cursor)} 0v120`} stroke="#94a3b8"/>
      <circle cx={x(cursor)} cy={y(gaps[cursor])} r="4" fill="#fff"/>
    </svg>
    <input aria-label="Inspect simulated lap" type="range" min="0" max={gaps.length - 1} value={cursor}
      onChange={e => setCursor(Number(e.target.value))}/>
    <small>Negative means faster. Stop costs appear on the following lap.</small>
  </div>
}

function Comparison({ date, request, copy }) {
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      simulateRace(date, JSON.parse(request), controller.signal).then(setResult).catch(error => {
        if (!controller.signal.aborted) setResult({ error: error.message })
      })
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [date, request, retry])
  if (!result) return <p role="status">Simulating the remaining laps…</p>
  if (result.error) return <p role="alert">{result.error} <button className="tab-btn"
    onClick={() => { setResult(null); setRetry(retry + 1) }}>Retry</button></p>
  const { projection, delta, reference, deltas, end } = result
  return <>
    <div className="sim-scores" aria-live="polite">
      <div>vs recorded plan<strong>{signed(delta)}</strong></div>
      {reference && <div>vs Phase 4 plan<strong>{signed(reference.delta)}</strong></div>}
      {projection && <div>Position estimate<strong>P{projection.actual_position} → P{projection.projected_position}</strong></div>}
    </div>
    {projection
      ? <p>Race time · {clock(projection.actual_seconds)} recorded → {clock(projection.projected_seconds)} simulated</p>
      : <p>Time comparison through lap {end}. A full-distance finish comparison is unavailable.</p>}
    {reference && <p>Phase 4 · {reference.stops.map(s => `Lap ${s.lap} → ${s.compound}`).join(' · ') || 'No stop'}
      {' '}<button className="tab-btn" onClick={() => copy(reference.stops)}>Use this plan</button></p>}
    {result.free_laps.length > 0 && <p>Zero pit loss after lap {result.free_laps.join(', ')} · Possible race suspension.</p>}
    {(result.extrapolated || reference?.extrapolated) && <p className="pit-warning">Low confidence · At least one plan exceeds tyre ages seen in training.</p>}
    <GapChart gaps={deltas} lap={end - deltas.length + 1}/>
    <small>The simulation adds the modelled time difference to the recorded finish. Rivals keep their times.
      Traffic, overtakes and changes in race order during interruptions are excluded.</small>
  </>
}

export default function Simulator({ date, driver, lap, stints, loss, requireTwo }) {
  const recorded = stints.filter(s => s.start > lap).map(s => ({ lap: s.start - 1, compound: s.compound }))
  const [stops, setStops] = useState(recorded)
  const [free, setFree] = useState(true)
  const finish = stints.at(-1).end
  const current = stints.find(s => s.start <= lap && s.end >= lap)
  if (!current || lap >= finish) return <p>Choose an earlier lap to simulate a strategy.</p>
  const mixed = recorded.some(s => slicks.includes(s.compound) !== slicks.includes(current.compound))
  const choices = mixed ? [...slicks, 'INTERMEDIATE'] : slicks.includes(current.compound) ? slicks : ['INTERMEDIATE']
  const request = JSON.stringify({ driver, lap, loss, require_two: requireTwo, free_restarts: free, stops })
  const update = (index, patch) => setStops(stops.map((stop, i) => i === index ? { ...stop, ...patch } : stop))
  const add = () => {
    const boundaries = [lap - 1, ...stops.map(s => s.lap), finish]
    const lengths = boundaries.slice(1).map((n, i) => n - boundaries[i])
    const i = lengths.indexOf(Math.max(...lengths))
    const before = i ? stops[i - 1].compound : current.compound
    const compound = before === 'INTERMEDIATE' ? before : before === 'HARD' ? 'MEDIUM' : 'HARD'
    const next = { lap: boundaries[i] + Math.floor(lengths[i] / 2), compound }
    setStops([...stops.slice(0, i), next, ...stops.slice(i)])
  }
  return <section className="simulator" aria-label="What-if race simulation">
    <div className="strategy-head">
      <h3>What-if race simulation</h3>
      <button className="tab-btn" onClick={() => setStops(recorded)}>Reset to recorded</button>
    </div>
    <small>Edit set changes from the end of lap {lap}. Pit loss and the dry tyre constraint follow the controls above.
      New stops use fresh tyres. Matching recorded stops retain the recorded starting age.</small>
    {stops.map((stop, i) => <div className="sim-stop" key={i}>
      <label>Stop {i + 1} · End of lap
        <input type="number" min={i ? stops[i - 1].lap + 1 : lap} max={(stops[i + 1]?.lap ?? finish) - 1}
          value={stop.lap} onChange={e => update(i, { lap: e.target.value === '' ? '' : Number(e.target.value) })}/>
      </label>
      <select aria-label={`Stop ${i + 1} compound`} value={stop.compound}
        onChange={e => update(i, { compound: e.target.value })}>
        {choices.map(c => <option key={c}>{c}</option>)}
      </select>
      <button className="tab-btn" aria-label={`Remove stop ${i + 1}`}
        onClick={() => setStops(stops.filter((_, j) => j !== i))}>Remove</button>
    </div>)}
    {!stops.length && <p>Stay on {current.compound} through lap {finish}</p>}
    <div className="sim-actions">
      <button className="tab-btn" disabled={stops.length >= Math.min(12, finish - lap) || stops.some(s => !s.lap)} onClick={add}>+ Add stop</button>
      <label><input type="checkbox" checked={free} onChange={e => setFree(e.target.checked)}/>Zero pit loss at inferred suspensions</label>
    </div>
    {mixed && <small>Preserve the recorded laps for switches between slicks and intermediates.</small>}
    <Comparison key={request} date={date} request={request} copy={setStops}/>
  </section>
}
