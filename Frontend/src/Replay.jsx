import { useEffect, useState } from 'react'
import { ArrowUpRight, CircleDot, CloudRain, Droplets, Flag, Gauge, ListOrdered, Pause, Play, Radio, StepBack, StepForward, Sun, Thermometer } from 'lucide-react'
import { getBoard } from './api'
import './Replay.css'
import Comparison from './Comparison'

const tires = { SOFT:'#ff5264', MEDIUM:'#ffcf46', HARD:'#eaeef3', INTERMEDIATE:'#41df96', WET:'#55a7ff' }
const team = d => d.color ? '#' + d.color : '#999'
const clock = seconds => seconds ? Math.floor(seconds/60)+':'+(seconds%60).toFixed(3).padStart(6,'0') : '—'
const gap = d => d.delayed ? '—' : d.position === 1 ? 'Leader' : typeof d.gap === 'number' ? '+' + d.gap.toFixed(3) : d.gap ?? '—'

function Tower({ board, driver, choose }) {
  const best=Math.min(...board.drivers.flatMap(d=>Object.values(d.times)))
  return <article className="panel tower">
    <div className="panel-head"><h2><ListOrdered/>Timing tower</h2><span className="micro">{board.drivers.length} cars</span></div>
    <div className="table-wrap"><table aria-label="Race timing"><thead><tr><th>Pos</th><th>Driver</th><th>Gap</th><th>Last lap</th><th>Tyre</th></tr></thead>
      <tbody>{board.drivers.map(d=><tr key={d.number} className={driver===d?'chosen':''} onClick={()=>choose(d.number)}>
        <td>{d.position||'—'}</td><td><button aria-pressed={driver===d} title={d.name}><i style={{background:team(d)}}/>{d.code||d.number}</button></td>
        <td>{gap(d)}</td><td style={{color:d.last_time===best?'#c28aff':undefined}}>{d.delayed?'—':clock(d.last_time)}</td>
        <td><b className="tire" title={d.compound} style={{color:tires[d.compound]}}>{d.compound?.[0]||'–'}</b> {d.age??'–'}</td>
      </tr>)}</tbody></table></div>
  </article>
}

function Driver({ d, board, analyse, loss, setLoss }) {
  const p=d.plan
  const best=Math.min(...Object.values(d.times))
  const call=d.delayed?'No recent lap':board.track==='Finished'?'Race finished':board.track!=='Green'?'Strategy paused':
    !p || p.reason?'No forecast':p.stops.length?`Box on lap ${p.best_pit_lap}`:'Stay out'
  return <div className="side-stack">
    <article className="panel driver">
      <div className="identity" style={{'--team':team(d)}}>
        <span className="micro">P{d.position||'–'} &nbsp; / &nbsp; {d.code}</span>
        <h2>{d.name}</h2><p><i/>{d.team}</p><em>{d.number}</em>
      </div>
      <div className="metrics">
        <div><small>Last lap</small><b>{clock(d.last_time)}</b></div>
        <div><small>Personal best</small><b>{clock(Number.isFinite(best) ? best : null)}</b></div>
      </div>
      <div className="sector-times">{d.sectors.map((s,i)=><div key={i} style={{borderColor:team(d)}}><small>S{i+1}</small>{s?.toFixed(3) ?? '—'}</div>)}</div>
    </article>
    <article className="panel pit-mini">
      <div className="panel-head"><h2><CircleDot/>Pit strategy</h2><label title="Assumed pit loss in seconds">Loss <input aria-label="Pit loss in seconds" type="number" min="0" max="60" value={loss} onChange={e=>setLoss(Math.max(0,Math.min(60,Math.round(+e.target.value))))}/> s</label></div>
      <div className="pit-body">
        <h3>{call}</h3><p>{p?.reason || (p?.window ? `${p.stops.length?'Pit window':'Alternative stop'} · L${p.window[0]}–${p.window[1]}` : board.track)}</p>
        <dl>
          <dt>Current set</dt><dd style={{color:tires[d.compound]}}>{d.compound ? d.compound[0]+d.compound.slice(1).toLowerCase() : '—'} · {d.age??'–'}L</dd>
          <dt>5-lap pace change</dt><dd>{d.forecast==null?'—':(d.forecast>0?'+':'')+d.forecast.toFixed(2)+' s/lap'}</dd>
          {p?.window && <><dt>Cost to pit next lap</dt><dd>+{p.pit_next_gap.toFixed(2)} s</dd></>}
        </dl>
        {p?.extrapolated && <small className="warning">Low confidence · Beyond trained tyre ages</small>}
        <button className="analysis-link" disabled={!d.lap} onClick={()=>analyse(d.number,d.lap)}>Open strategy <ArrowUpRight/></button>
      </div>
    </article>
    <article className="panel radio"><div className="panel-head"><h2><Radio/>Race control</h2></div>
      {board.messages.length?board.messages.map((m,i)=><div key={i}><b>L{m.lap??'–'}</b><span>{m.text}</span></div>):<p>No messages yet</p>}
    </article>
  </div>
}

export default function Replay({date,banner,focus,analyse}) {
  const [lap,setLap]=useState(focus.lap || 18)
  const [number,choose]=useState(focus.driver)
  const [opponent,compare]=useState(null)
  const [running,play]=useState(false)
  const [speed,setSpeed]=useState(1)
  const [loss,setLoss]=useState(22)
  const [board,setBoard]=useState(null)
  const [trace,setTrace]=useState(null)
  const [error,setError]=useState('')
  const [retry,reload]=useState(0)
  const ready=board && board.lap===lap && board.loss===loss
  useEffect(()=>{
    const c=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const result=await getBoard(`/replay/${date}?lap=${lap}&loss=${loss}`,c.signal)
        if(c.signal.aborted)return
        setBoard(result);setLap(result.lap);setError('')
        compare(previous => previous ?? result.drivers.find(r=>r.number!==(focus.driver ?? result.drivers.find(v=>v.code==='VER')?.number))?.number)
        if(result.lap>=result.finish)play(false)
      }catch(e){if(!c.signal.aborted){setError(e.message);play(false)}}
    },120)
    return ()=>{clearTimeout(timer);c.abort()}
  },[date,lap,loss,retry,focus.driver])
  const key=board?.key
  useEffect(()=>{
    if(!key)return
    const c=new AbortController()
    getBoard(`/replay/${date}/circuit`,c.signal).then(setTrace).catch(()=>{if(!c.signal.aborted)setTrace({})})
    return ()=>c.abort()
  },[key,date])
  useEffect(()=>{
    if(!running || !ready || lap>=board.finish)return
    const timer=setTimeout(()=>setLap(lap+1),3000/speed)
    return ()=>clearTimeout(timer)
  },[running,ready,board,lap,speed])
  const d=board?.drivers.find(r=>number?r.number===number:r.code==='VER') || board?.drivers[0]
  const rival=board?.drivers.find(r=>r.number===opponent && r!==d) || board?.drivers.find(r=>r!==d)
  function primary(n) {
    if(n===rival?.number)compare(d.number)
    choose(n)
  }
  const weather=d?.weather
  const seek=n=>{play(false);setLap(n)}
  const Rain=weather?.rainfall?CloudRain:Sun
  return <>
    <div className="race-head">{banner}
      {weather && <div className="weather">
        <span><Rain/>{weather.rainfall?'Rain':'No rain'}</span>
        <span><Thermometer/>Track <b>{weather.track_temperature}°C</b></span>
        <span><Droplets/>Humidity <b>{weather.humidity}%</b></span></div>}
    </div>
    {error && <button className="notice" onClick={()=>{setError('');reload(i=>i+1)}}>{error} · Retry</button>}
    {!board && !error && <div className="notice loading"><Gauge/> Loading race timing and strategy…</div>}
    {board && !d && <p className="notice">No driver timing available for this race.</p>}
    {d && <>
      <div className="player panel">
        <div className="transport">
          <button className="icon" aria-label="Previous lap" disabled={lap<=2} onClick={()=>seek(lap-1)}><StepBack fill="currentColor"/></button>
          <button className="play" aria-label={running?'Pause':'Play'} onClick={()=>{if(lap>=board.finish)setLap(2);play(!running)}}>{running?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button>
          <button className="icon" aria-label="Next lap" disabled={lap>=board.finish} onClick={()=>seek(lap+1)}><StepForward fill="currentColor"/></button>
        </div>
        <div className="lap">LAP <b>{lap}</b> / {board.finish}</div>
        <input aria-label="Replay lap" type="range" min="2" max={board.finish} value={lap} onChange={e=>seek(+e.target.value)} style={{'--fill':(lap-2)/(board.finish-2)*100+'%'}}/>
        <select aria-label="Playback speed" title="1× advances one lap every three seconds" value={speed} onChange={e=>setSpeed(+e.target.value)}>{[.5,1,2,4].map(s=><option key={s} value={s}>{s}×</option>)}</select>
        <span className="flag" style={{color:board.track==='Green'?'#58e7a4':board.track==='Red flag'?'#ff6878':'#ffc85d'}}><Flag fill="currentColor"/>{ready?board.track==='Green'?'Green flag':board.track:'Updating'}</span>
      </div>
      {rival && <Comparison board={board} date={date} trace={trace} drivers={[d,rival]} choose={primary} compare={compare}/>}
      <details className="more-timing">
        <summary>Timing tower, pit strategy &amp; race control</summary>
        <div className="workspace">
          <Tower board={board} driver={d} choose={primary}/>
          <Driver d={d} board={board} analyse={analyse} loss={loss} setLoss={setLoss}/>
        </div>
      </details>
    </>}
  </>
}
