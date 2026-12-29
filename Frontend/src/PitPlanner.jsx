import { useEffect, useState } from 'react'
import Simulator from './Simulator'
import { getPitPlan } from './api'

function Plan({ date, driver, lap, loss, requireTwo }) {
  const [plan, setPlan] = useState(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      getPitPlan(date, { driver, lap, loss, require_two: requireTwo }, controller.signal)
        .then(setPlan)
        .catch(error => {
          if (!controller.signal.aborted) setPlan({ error: error.message })
        })
    }, 150)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [date, driver, lap, loss, requireTwo, retry])

  if (!plan) return <p role="status">Comparing stop strategies…</p>
  if (plan.error) return <p role="alert">{plan.error} <button className="tab-btn"
    onClick={() => { setPlan(null); setRetry(retry + 1) }}>Retry</button></p>
  if (plan.reason) return <p>{plan.reason}</p>

  const [start, end] = plan.window
  const stopping = plan.stops.length > 0
  return <div aria-live="polite">
    <div className="pit-summary">
      <strong>{stopping ? `Pit at the end of lap ${plan.best_pit_lap}` : 'Lowest simulated time · No stop'}</strong>
      <span>Through lap {plan.finish}</span>
    </div>
    {stopping
      ? <p>{plan.stops.map(s => `Lap ${s.lap} → ${s.compound}`).join('  ·  ')}</p>
      : <p>Best stop alternative · Lap {plan.best_pit_lap} → {plan.best_pit_compound} (+{plan.best_stop_gap.toFixed(2)} s)</p>}
    <p>First stop within 1 s of the best pit plan · {start === end ? `Lap ${start}` : `Laps ${start}–${end}`}</p>
    <div className="pit-window" aria-hidden="true">
      <span style={{ left: ((start - 1) / plan.finish * 100) + '%', width: ((end - start + 1) / plan.finish * 100) + '%' }} />
      <i style={{ left: ((plan.best_pit_lap - .5) / plan.finish * 100) + '%' }} />
    </div>
    <div className="pit-deltas">
      <span>Pit on lap {lap + 1} <b>+{plan.pit_next_gap.toFixed(2)} s</b></span>
      <span>No stop <b>{plan.change_required ? 'Excluded by tyre rule' : `+${plan.stay_out_gap.toFixed(2)} s`}</b></span>
    </div>
    {plan.extrapolated && <p className="pit-warning">Low confidence · This plan exceeds tyre ages in training. Tyre life is uncertain.</p>}
    <small>Time gaps compare total race time against the quickest scenario.
      {' '}{plan.forecast_used ? 'Includes the five-lap forecast.' : 'Uses historical tyre costs only.'}</small>
  </div>
}

export default function PitPlanner({ date, driver, lap, stints }) {
  const [loss, setLoss] = useState(22)
  const [requireTwo, setRequireTwo] = useState(true)
  const next = stints.find(s => s.start > lap)
  return <section className="pit-planner" aria-label="Pit strategy">
    <div className="strategy-head">
      <h3>Pit strategy after lap {lap}</h3>
      <span className="badge">Race simulation</span>
    </div>
    <Plan key={[driver, lap, loss, requireTwo].join('-')} date={date}
      driver={driver} lap={lap} loss={loss} requireTwo={requireTwo} />
    {next && <small>Recorded set change after lap {next.start - 1} → {next.compound}.
      Changes during race suspensions are included.</small>}
    <label className="pit-loss">Time lost per stop
      <input type="range" min="0" max="60" step="1" value={loss}
        onChange={event => setLoss(Number(event.target.value))} />
      <b>{loss} s</b>
    </label>
    <label><input type="checkbox" checked={requireTwo} onChange={e => setRequireTwo(e.target.checked)} />
      Require two different compounds in a dry race</label>
    <small>Assumes stable conditions, up to two more stops and fresh sets available.
      No traffic, safety cars, red flags or tyre failures. Pit loss is an adjustable assumption.</small>
    <details>
      <summary>How closely did the simulation match 2024?</summary>
      <small>From lap 4 with 22 s per stop, 109 of 380 recorded first changes fell within
        the simulated window. The median difference was 12 laps. This measures agreement
        with team decisions, not time saved.</small>
    </details>
    <Simulator key={[driver, lap].join('-')} date={date} driver={driver} lap={lap}
      stints={stints} loss={loss} requireTwo={requireTwo} />
  </section>
}
