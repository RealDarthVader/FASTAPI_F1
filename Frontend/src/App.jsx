import { useState, useEffect } from 'react'
import { CalendarDays, Trophy, Star, Timer, ChartNoAxesCombined, ChevronDown, ArrowUpRight, Play, Flag } from 'lucide-react'
import Strategy from './Strategy'
import Replay from './Replay'
import { getSchedule, getDriverResults, getFavorites, addFavorite, deleteFavorite } from './api'
import './App.css'

const sections = [
  ['replay', 'Race replay', Timer], ['strategy', 'Strategy', ChartNoAxesCombined],
  ['races', 'Calendar', CalendarDays], ['drivers', 'Results', Trophy], ['favorites', 'Favorites', Star],
]
const tabs = () => sections.find(([key]) => location.hash === '#' + key)?.[0] || 'replay'
const dateOf = race => race?.EventDate.slice(0, 10)
const day = date => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' })
const today = new Date().toISOString().slice(0,10)
const canReplay = r => dateOf(r) >= '2023-01-01' && dateOf(r) < today

function Results({ year, race, favorites, toggle }) {
  const [drivers, setDrivers] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    getDriverResults(year, race.EventName).then(rows => { if (active) setDrivers(rows) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [year, race])
  if (error) return <p className="notice">Results unavailable for this event. Try another round.</p>
  if (!drivers) return <p className="notice">Loading classification…</p>
  if (!drivers.length) return <p className="notice">No results recorded yet.</p>
  return <div className="panel table-wrap">
    <table><thead><tr>{['Pos','No.','Driver','Team','Points','Favorite'].map(t => <th key={t}>{t}</th>)}</tr></thead>
      <tbody>{drivers.map(d => {
        const saved = favorites.find(f => f.driver_name === d.BroadcastName)
        return <tr key={d.DriverNumber}>
          <td><b className={d.Position === 1 ? 'accent' : ''}>{d.Position ? 'P' + d.Position : '—'}</b></td>
          <td className="mono">{d.DriverNumber}</td><td><b>{d.BroadcastName}</b></td><td>{d.TeamName}</td>
          <td className="mono">{d.Points}</td>
          <td><button className="icon" aria-label={'Favorite ' + d.BroadcastName} aria-pressed={!!saved}
            onClick={() => toggle(saved,d)}><Star fill={saved ? 'currentColor' : 'none'}/></button></td>
        </tr>
      })}</tbody></table>
  </div>
}

export default function App() {
  const [tab, setTab] = useState(tabs)
  const [year, setYear] = useState(2024)
  const [calendar, setCalendar] = useState(null)
  const [favorites, setFavorites] = useState([])
  const [selected, setSelected] = useState('2024-11-03')
  const [focus, setFocus] = useState({})
  const [reload, setReload] = useState(0)
  const [problem, setProblem] = useState('')
  const schedule = calendar?.year === year ? calendar.rows : null
  const timed = tab === 'replay' || tab === 'strategy'
  const races = schedule?.filter(r => !timed || canReplay(r)) || []
  const race = races.find(r => dateOf(r) === selected) || races[0]
  const date = dateOf(race)
  const session = focus.date === date ? focus : {}
  const years = Array.from({ length: Number(today.slice(0,4)) - 1949 }, (_, i) => Number(today.slice(0,4)) - i)

  useEffect(() => {
    function onTab() { setTab(tabs()); window.scrollTo(0,0) }
    window.addEventListener('hashchange', onTab)
    return () => window.removeEventListener('hashchange', onTab)
  }, [])
  useEffect(() => {
    let active = true
    getSchedule(year).then(rows => { if (active) setCalendar({year,rows}) })
      .catch(() => { if (active) setCalendar({year,rows:[],error:true}) })
    return () => { active = false }
  }, [year,reload])
  useEffect(() => {
    getFavorites().then(setFavorites).catch(() => setProblem('Favorites could not be loaded.'))
  }, [])

  async function toggle(saved,d) {
    try {
      if (saved) {
        await deleteFavorite(saved.driver_code)
        setFavorites(list => list.filter(f => f.id !== saved.id))
      } else {
        const result = await addFavorite({ driver_code:d.DriverNumber, driver_name:d.BroadcastName,
          team_name:d.TeamName, user_notes:race.EventName + ' · ' + year })
        setFavorites(list => [...list,result])
      }
    } catch { setProblem('Could not update favorites. Check for a saved driver with the same number.') }
  }

  function open(r, target) {
    setSelected(dateOf(r))
    setFocus({})
    location.assign('#' + target)
  }
  const banner = race && <div className="event">
    <div className="eyebrow"><Flag size={13}/> Round {String(race.RoundNumber).padStart(2,'0')} <i/> {day(date)}</div>
    <div className="event-select">
      <h1>{race.EventName}</h1><ChevronDown/>
      <select aria-label="Grand Prix" value={date} onChange={e => { setSelected(e.target.value); setFocus({}) }}>
        {races.map(r => <option key={r.RoundNumber} value={dateOf(r)}>R{r.RoundNumber} · {r.EventName}</option>)}
      </select>
    </div>
  </div>

  return <>
    <header className="mast"><div className="shell">
      <a className="brand" href="#replay"><img src="/apex.svg" alt=""/>APEX</a>
      <nav>{sections.map(([key,title,Icon]) => <a key={key} aria-current={tab===key ? 'page' : undefined} href={'#'+key}><Icon/>{title}</a>)}</nav>
      <label className="season"><CalendarDays/><select aria-label="Season" value={year} onChange={e => {
        setYear(+e.target.value); setFocus({}); setSelected('')
      }}>{years.map(yr => <option key={yr}>{yr}</option>)}</select><ChevronDown/></label>
    </div></header>
    <main className="shell">
      {problem && <button className="notice" onClick={() => setProblem('')}>{problem} ×</button>}
      {tab === 'favorites' ? <>
        <div className="page-title"><span className="eyebrow">Driver collection</span><h1>Favorites</h1></div>
        {!favorites.length && <div className="notice">Star drivers in <a href="#drivers">race results</a> to save them here.</div>}
        <div className="cards">{favorites.map(f => <article key={f.id} className="panel round">
          <div className="row"><b className="accent mono">#{f.driver_code}</b>
            <button className="icon accent" aria-label={'Remove '+f.driver_name} onClick={() => toggle(f)}><Star fill="currentColor"/></button></div>
          <h2>{f.driver_name}</h2><p>{f.team_name}</p><small>{f.user_notes}</small>
        </article>)}</div>
      </> : !schedule ? <div className="notice">Loading {year} season…</div>
        : calendar.error ? <button className="notice" onClick={() => {setCalendar(null);setReload(n => n+1)}}>Calendar unavailable · Retry</button>
        : tab === 'races' ? <>
          <div className="page-title"><span className="eyebrow">{schedule.length} rounds</span><h1>{year} race calendar</h1></div>
          <div className="cards">{schedule.map(r => <article key={r.RoundNumber} className="panel round">
            <div className="row"><span className="eyebrow">R{String(r.RoundNumber).padStart(2,'0')}</span><small>{day(dateOf(r))}</small></div>
            <h2>{r.EventName}</h2><p>{r.Location} · {r.Country}</p>
            <div className="actions">{canReplay(r) && <button className="primary" onClick={() => open(r,'replay')}><Play/> Replay</button>}
              <button onClick={() => open(r,'drivers')}>Results <ArrowUpRight/></button>
              {canReplay(r) && <button onClick={() => open(r,'strategy')}>Strategy</button>}</div>
          </article>)}</div>
        </> : !race ? <div className="notice">Choose a season with completed races from 2023 onwards or browse the <a href="#races">calendar</a>.</div>
          : tab === 'replay' ? <Replay key={date} date={date} banner={banner} focus={session} analyse={(driver,lap) => {
            setFocus({date,driver,lap}); location.assign('#strategy')
          }}/> : <><div className="page-title">{banner}</div>
            {tab === 'drivers' ? <Results key={date} year={year} race={race} favorites={favorites} toggle={toggle}/>
              : <Strategy key={date} date={date} focus={session}/>}</>}
    </main>
  </>
}
