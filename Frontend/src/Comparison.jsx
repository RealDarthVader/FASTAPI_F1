import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { getBoard } from './api'
import './Comparison.css'

const red = '#ff4047'
const yellow = '#ffe455'
const format = t => t ? Math.floor(t / 60) + ':' + (t % 60).toFixed(3).padStart(6, '0') : '—'
const signed = t => (t > 0 ? '+' : '') + t.toFixed(3) + 's'

function Profile({driver, other, board, change, car, right}) {
  const time = driver.times[board.lap]
  const versus = other.times[board.lap]
  const words = driver.name?.split(' ') || [driver.code]
  return <div className={'profile' + (right ? ' right' : '')} style={{'--ink':right ? yellow : red}}>
    <div className="profile-label"><span>Pos</span><span>Driver</span></div>
    <div className="driver-band">
      <b>{driver.position ?? '–'}</b>
      <div className="surname"><span>{words.slice(0,-1).join(' ')}</span>
        <strong>{words.at(-1)}<ChevronDown/></strong><small>{driver.team}</small>
      </div>
      <em>{driver.number}</em>
      <select aria-label={right?'Comparison driver':'Primary driver'} value={driver.number} onChange={e=>change(+e.target.value)}>
        {board.drivers.map(d=><option key={d.number} value={d.number} disabled={d===other}>{d.name} · {d.code}</option>)}
      </select>
    </div>
    <div className="pair-times">
      <div>Lap time<b>{format(time)}</b></div>
      <div>Lap gap<b>{time && versus ? signed(time - versus) : '—'}</b></div>
    </div>
    <div className="inputs">
      {[['full','Full throttle'],['brake','Braking'],['partial','Partial / coast']].map(([field,label])=>
        <div className="measure" key={field}>
          <div>{label}<div className="meter"><span style={{width:(car?.[field]||0)+'%'}}/></div></div>
          <b>{car ? Math.round(car[field])+'%' : '—'}</b>
        </div>)}
    </div>
  </div>
}

function Circuit({trace, colors, board}) {
  if (!trace?.points) return <div className="circuit-fallback">{trace ? board.circuit : 'Drawing circuit…'}</div>
  const xs=trace.points.map(p=>p[1]),ys=trace.points.map(p=>p[2])
  const minX=Math.min(...xs),minY=Math.min(...ys)
  const w=Math.max(...xs)-minX,h=Math.max(...ys)-minY
  const scale=Math.min(360/Math.max(w,h),183/Math.min(w,h))
  const points=trace.points.map(([,x,y])=>{
    const dx=(x-minX-w/2)*scale,dy=(y-minY-h/2)*scale
    return h>w?[220-dy,121+dx]:[220+dx,121+dy]
  })
  const breaks=[0,...trace.sectors.map(t=>trace.points.findIndex(p=>p[0]>=t)),points.length]
  const labels = []
  const sectorLabels = colors.map((_, i) => {
    const section = points.slice(breaks[i], breaks[i+1])
    let label = null, score = -Infinity
    for (const fraction of [.5,.4,.6,.3,.7,.2,.8]) {
      const anchor = section[Math.floor(section.length*fraction)]
      if (!anchor) continue
      for (let k=0;k<8;k++) {
        const x = anchor[0]+25*Math.cos(k*Math.PI/4)
        const y = anchor[1]+25*Math.sin(k*Math.PI/4)
        if (x<14 || x>426 || y<10 || y>232) continue
        const clearance = Math.min(...points.map(([u,v])=>Math.hypot(u-x,v-y)))
        const overlap = labels.some(([u,v])=>Math.hypot(u-x,v-y)<48)
        const value = clearance - Math.abs(.5-fraction)*15 - (overlap ? 60 : 0)
        if (value>score) { score=value; label=[x,y] }
      }
    }
    if (label) labels.push(label)
    return label
  })
  return <svg className="duel-map" viewBox="0 0 440 242" role="img" aria-label={board.circuit+' circuit colored by faster driver in each sector'}>
    <polygon points={points.join(' ')} fill="none" stroke="#30303c" strokeWidth="10" strokeLinejoin="round"/>
    {colors.map((color,i)=>{
      const segment=[...points,points[0]].slice(breaks[i],breaks[i+1]+1)
      if(!segment.length)return null
      const label=sectorLabels[i]
      return <g key={i}>
        <polyline points={segment.join(' ')} stroke={color} strokeWidth="5.5" fill="none" strokeLinejoin="round"/>
        {label && <text x={label[0]} y={label[1]+5} fill={color} textAnchor="middle" stroke="#12121c" paintOrder="stroke" strokeWidth="5" fontWeight="850" fontSize="14">S{i+1}</text>}
      </g>
    })}
    <g transform={`translate(${points[0].join(' ')})`}>
      <path stroke="white" strokeWidth="2" d="M0 6V-21"/><rect x="1" y="-21" width="16" height="10" fill="white"/>
      <path d="M1 -21h5v5H1zm5 5h5v5H6zm5-5h5v5h-5z" fill="#101218"/>
    </g>
  </svg>
}

function Traces({a,b,drivers,colors}) {
  const [cursor, setCursor]=useState(null)
  const all=[...a.speed,...b.speed]
  const min=Math.floor(Math.min(...all)/10)*10, max=Math.ceil(Math.max(...all)/10)*10
  const delta=a.elapsed.map((t,i)=>t-b.elapsed[i])
  const bound=Math.max(.05,...delta.map(Math.abs))
  const path=(data,fn)=>data.map((v,i)=>[i,fn(v)]).join(' ')
  const speedY=v=>6+88*(max-v)/Math.max(1,max-min)
  const signal=(values,fn,color)=><polyline points={path(values,fn)} fill="none" stroke={color}
    vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeWidth="1.8"/>
  const sectors=drivers[0].sectors
  const boundaries=[0,...[sectors[0],sectors[0]+sectors[1]].map((t,i)=>{
    const index=a.elapsed.findIndex(v=>v>=t)
    return index>0 ? index/3 : (i+1)*100/3
  }),100]
  const index=cursor ?? 300
  return <section className="speed-comparison">
    <div className="axis"><span>Speed</span><span>Delta</span></div>
    <div className="channels" onPointerMove={e=>{
      const rect=e.currentTarget.getBoundingClientRect()
      setCursor(Math.min(300,Math.max(0,Math.round(300*(e.clientX-rect.left)/rect.width))))
    }} onPointerLeave={()=>setCursor(null)}>
      <div className="sector-bands">{colors.map((c,i)=>{
        const diff=drivers[0].sectors[i]-drivers[1].sectors[i]
        return <div key={i} style={{width:(boundaries[i+1]-boundaries[i])+'%', '--winner':c}}>
          <span>Sector {i+1}</span>
          <b>{drivers.every(d=>d.sectors[i]) ? (diff===0?'Tie':drivers[diff<0?0:1].code+' −'+Math.abs(diff).toFixed(3)+'s') : '—'}</b>
        </div>
      })}</div>
      <div className="speed-line">
        <small>{max} km/h</small><small>{min} km/h</small>
        <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-label="Overlaid speed by estimated lap distance" role="img">
          {signal(b.speed,speedY,yellow)}{signal(a.speed,speedY,red)}
        </svg>
      </div>
      <div className="delta-line">
        <div>{drivers[0].code} faster</div><div>{drivers[1].code} faster</div>
        <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-label="Cumulative time gap relative to the second driver" role="img">
          <line x1="0" x2="300" y1="50" y2="50" stroke={yellow} strokeWidth="1.4" vectorEffect="non-scaling-stroke"/>
          {signal(delta,v=>50+43*v/bound,red)}
        </svg>
      </div>
      {cursor!=null && <i className="crosshair" style={{left:cursor/3+'%'}}/>}
    </div>
    <div className="readout">
      <span>{cursor==null?'Finish':Math.round(index/3)+'% lap'}</span>
      <b style={{color:red}}>{drivers[0].code} {Math.round(a.speed[index])} km/h</b>
      <b style={{color:yellow}}>{drivers[1].code} {Math.round(b.speed[index])} km/h</b>
      <span>Δ {signed(delta[index])}</span>
    </div>
  </section>
}

export default function Comparison({board, date, trace, drivers, choose, compare}) {
  const [first,second]=drivers
  const [response,setResponse]=useState(null)
  const [retry,setRetry]=useState(0)
  const key=[date,board.lap,first.number,second.number].join('/')
  const data=response?.key===key && response.retry===retry ? response.data : null
  const lap=board.lap, left=first.number, right=second.number
  useEffect(()=>{
    const c=new AbortController()
    const timer=setTimeout(async()=>{
      const data=await Promise.all([left,right].map(driver=>
        getBoard(`/replay/${date}/telemetry?driver=${driver}&lap=${lap}`,c.signal).catch(()=>null)))
      if(!c.signal.aborted)setResponse({key,data,retry})
    },150)
    return ()=>{clearTimeout(timer);c.abort()}
  },[key,lap,left,right,date,retry])
  const colors=[0,1,2].map(i=>{
    const [a,b]=drivers.map(d=>d.lap===lap && d.sectors[i])
    return !a||!b||a===b?'#888898':a<b?red:yellow
  })
  return <div className="comparison">
    <div className="matchup">
      <Profile driver={first} other={second} board={board} change={choose} car={data?.[0]}/>
      <div className="map-box"><Circuit trace={trace} colors={colors} board={board}/>
        <small>{board.circuit} · Faster driver by sector</small></div>
      <Profile driver={second} other={first} board={board} change={compare} car={data?.[1]} right/>
    </div>
    {!data ? <div className="trace-status">Loading lap {lap} telemetry…</div> :
      drivers.every(d=>d.lap===lap) && data.every(Boolean) ? <Traces a={data[0]} b={data[1]} drivers={drivers} colors={colors}/> :
      <div className="trace-status">No complete speed comparison for lap {lap}. Choose another lap or driver.
        <button onClick={()=>{setResponse(null);setRetry(v=>v+1)}}>Retry</button></div>}
  </div>
}
