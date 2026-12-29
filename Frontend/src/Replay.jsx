import { useEffect, useState } from 'react'
import { Activity, ArrowUpRight, CircleDot, CloudRain, Droplets, Flag, Gauge, ListOrdered, Map, Pause, Play, Radio, StepBack, StepForward, Sun, Thermometer, Timer } from 'lucide-react'
import { getBoard } from './api'
import './Replay.css'

const tires = { SOFT:'#ff5264', MEDIUM:'#ffcf46', HARD:'#eaeef3', INTERMEDIATE:'#41df96', WET:'#55a7ff' }
const sectors = ['#ff6379','#a784ff','#50d4fa']
const team = d => d.color ? '#' + d.color : '#999'
const clock = seconds => seconds ? Math.floor(seconds/60)+':'+(seconds%60).toFixed(3).padStart(6,'0') : '—'
const gap = d => d.delayed ? '—' : d.position === 1 ? 'Leader' : typeof d.gap === 'number' ? '+' + d.gap.toFixed(3) : d.gap ?? '—'

function Track({ trace, board, driver, choose }) {
  if (!trace) return <div className="empty">Drawing circuit…</div>
  if (!trace.points) return <div className="empty">Circuit trace unavailable</div>
  const xs = trace.points.map(p=>p[1]), ys = trace.points.map(p=>p[2])
  const left = Math.min(...xs), top = Math.min(...ys)
  const w = Math.max(...xs)-left, h = Math.max(...ys)-top
  const scale = Math.min(452/Math.max(w,h),252/Math.min(w,h))
  const points = trace.points.map(([,x,y])=>{
    const dx=(x-left-w/2)*scale, dy=(y-top-h/2)*scale
    return h>w ? [270-dy,159+dx] : [270+dx,159+dy]
  })
  const split = [0,...trace.sectors.map(t=>trace.points.findIndex(p=>p[0]>=t)),points.length]
  const cars = board.drivers.filter(d=>d.progress!=null).sort((a,b)=>Number(a===driver)-Number(b===driver))
  return <svg className="circuit" viewBox="0 0 540 318" aria-label="Circuit sectors and estimated car positions" role="img">
    <polygon points={points.join(' ')} fill="none" stroke="#353c48" strokeWidth="12" strokeLinejoin="round"/>
    {sectors.map((color,i)=><polyline key={color} stroke={color} fill="none" strokeWidth="4" strokeLinejoin="round"
      points={[...points,points[0]].slice(split[i],split[i+1]+1).join(' ')}/>)}
    <g transform={`translate(${points[0].join(' ')})`}>
      <path stroke="#fff" strokeWidth="2" d="M0 5V-22"/><rect x="1" y="-22" width="16" height="10" fill="white"/>
      <path d="M1 -22h5v5H1zm5 5h5v5H6zm5-5h5v5h-5z" fill="#101218"/>
    </g>
    {cars.map(d=>{
      const ix=trace.points.findIndex(p=>p[0]>=d.progress)
      const [x,y]=points[ix<0?0:ix]
      const selected = driver===d
      const dy=y<48?34:-34
      return <g key={d.number} transform={`translate(${x} ${y})`} onClick={()=>choose(d.number)}>
        <title>{d.code} · P{d.position}</title>
        {selected && <><circle r="14" fill="#d4fc4633" stroke="#d4fc46"/><path d={`M0 0V${dy}`} stroke="#d4fc46"/>
          <rect x="-20" y={dy-10} width="40" height="20" fill="#d4fc46" rx="4"/>
          <text y={dy+4} fontSize="13" textAnchor="middle" fontWeight="850">{d.code}</text></>}
        <circle r={selected?7:5.5} fill={selected?'#d4fc46':team(d)} stroke="#0a0c0e" strokeWidth="2"/>
      </g>
    })}
  </svg>
}

function Pace({ driver, board }) {
  const other=board.drivers.find(d=>d!==driver && !d.delayed)
  const end=board.lap, start=Math.max(2,end-14)
  const laps=Array.from({length: Math.max(1,end-start+1)},(_,i)=>i+start)
  const lines=[driver,other].filter(Boolean)
  const values=lines.flatMap(d=>laps.map(i=>d.times[i])).filter(Boolean)
  const low=Math.floor(Math.min(...values)), high=Math.max(low+1,Math.ceil(Math.max(...values)))
  const x=i=>56+420*i/Math.max(laps.length-1,1)
  const y=t=>13+124*(high-t)/(high-low)
  return <article className="panel pace-plot">
    <div className="panel-head"><h2><Activity/>Lap times</h2><div className="legend">{lines.map((d,i)=>
      <span key={d.number}><i style={{background:i?'#5fcaff':'var(--accent)'}}/>{d.code}</span>)}</div></div>
    {values.length ? <svg viewBox="0 0 500 170" aria-label="Recent lap times compared to the leading rival" role="img">
      {[0,1,2,3].map(i=><g key={i}><path d={`M56 ${13+124*i/3}H476`} stroke="#31363c" strokeDasharray="4 4"/>
        <text x="3" y={17+124*i/3}>{clock(high-(high-low)*i/3).slice(0,-2)}</text></g>)}
      {laps.map((lap,i)=>i%Math.ceil(laps.length/8)===0 && <text key={i} textAnchor="middle" x={x(i)} y="158">L{lap}</text>)}
      {lines.map((d,k)=>{
        const color=k?'#5fcaff':'#d4fc46'
        return <g key={d.number}><path d={laps.map((n,i)=>d.times[n]?`${i && d.times[n-1]?'L':'M'}${x(i)} ${y(d.times[n])}`:'').join(' ')}
          stroke={color} fill="none" strokeWidth="2.2" strokeLinejoin="round"/>
          {laps.map((n,i)=>d.times[n] && <circle key={i} cx={x(i)} cy={y(d.times[n])} r="3" fill={color}><title>{d.code} · Lap {n} · {clock(d.times[n])}</title></circle>)}</g>
      })}
    </svg> : <p className="notice">No lap times available.</p>}
  </article>
}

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
      <div className="sector-times">{d.sectors.map((s,i)=><div key={i} style={{borderColor:sectors[i]}}><small>S{i+1}</small>{s?.toFixed(3) ?? '—'}</div>)}</div>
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
        if(result.lap>=result.finish)play(false)
      }catch(e){if(!c.signal.aborted){setError(e.message);play(false)}}
    },120)
    return ()=>{clearTimeout(timer);c.abort()}
  },[date,lap,loss,retry])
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
      <div className="workspace">
        <Tower board={board} driver={d} choose={choose}/>
        <div className="mid">
          <article className="panel track"><div className="panel-head"><h2><Map/>{board.circuit}</h2>
            <div className="legend">{sectors.map((c,i)=><span key={c}><i style={{background:c}}/>S{i+1}</span>)}</div></div>
            <div className="track-grid"><Track trace={trace} board={board} driver={d} choose={choose}/></div>
            <div className="track-note"><Timer/> Estimated positions <span>Lap {board.lap} · Replay</span></div>
          </article>
          <Pace driver={d} board={board}/>
        </div>
        <Driver d={d} board={board} analyse={analyse} loss={loss} setLoss={setLoss}/>
      </div>
    </>}
  </>
}
