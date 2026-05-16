import { useState, useEffect, useCallback, useRef } from 'react'
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Cell
} from 'recharts'
import { api } from '../api/client'

const mono    = "'Space Mono','Courier New',monospace"
const display = "'Oswald','Arial Narrow',Arial,sans-serif"
const ui      = "'Inter','Segoe UI',Arial,sans-serif"

const C = {
  bg: '#080808', panel: '#0a0a0a', border: '#1e1e1e',
  red: '#e8002d', t1: '#f0f0f0', t2: '#cccccc', t3: '#999999', t4: '#666666',
}

/* ── Stat card ───────────────────────────────────────────── */
function Stat({ label, v1, v2, c1, c2, better = 'lower', format = v => v }) {
  const b1 = better === 'lower' ? v1 <= v2 : v1 >= v2
  const b2 = better === 'lower' ? v2 <= v1 : v2 >= v1
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, padding: '20px 24px' }}>
      <div style={{ fontFamily: mono, fontSize: 9, letterSpacing: '0.22em', color: C.t4, marginBottom: 14 }}>
        {label}
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontFamily: display, fontSize: 32, fontWeight: 700, color: b1 ? c1 : C.t2, lineHeight: 1 }}>
            {format(v1)}
          </div>
          {b1 && <div style={{ fontFamily: mono, fontSize: 9, color: c1, letterSpacing: '0.15em', marginTop: 4 }}>▲ AHEAD</div>}
        </div>
        <div style={{ fontFamily: mono, fontSize: 11, color: C.t4 }}>VS</div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontFamily: display, fontSize: 32, fontWeight: 700, color: b2 ? c2 : C.t2, lineHeight: 1 }}>
            {format(v2)}
          </div>
          {b2 && <div style={{ fontFamily: mono, fontSize: 9, color: c2, letterSpacing: '0.15em', marginTop: 4 }}>▲ AHEAD</div>}
        </div>
      </div>
    </div>
  )
}

/* ── Driver selector dropdown ────────────────────────────── */
function DriverSelect({ drivers, value, onChange, disabled, color }) {
  const [open, setOpen] = useState(false)
  const ref = useRef()
  const listRef = useRef()

  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  // When dropdown opens, scroll selected item into view
  useEffect(() => {
    if (open && listRef.current) {
      const selected = listRef.current.querySelector('[data-selected="true"]')
      if (selected) selected.scrollIntoView({ block: 'nearest' })
    }
  }, [open])

  const selected = drivers.find(d => d.driver_ref === value)
  return (
    <div ref={ref} style={{ position: 'relative', userSelect: 'none', minWidth: 240 }}>
      <button onClick={() => !disabled && setOpen(o => !o)} style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
        background: '#141414', border: `1px solid ${open ? color : '#333'}`,
        cursor: 'pointer', transition: 'border-color 120ms',
      }}>
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0 }} />
        <span style={{ flex: 1, textAlign: 'left', fontFamily: mono, fontSize: 12, fontWeight: 700, color: C.t1, letterSpacing: '0.08em' }}>
          {selected ? selected.code : 'SELECT'}
        </span>
        <span style={{ fontFamily: ui, fontSize: 12, color: C.t3, flex: 2, textAlign: 'left' }}>
          {selected ? selected.name : '—'}
        </span>
        <svg width="10" height="6" viewBox="0 0 10 6" fill="none" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 200ms', flexShrink: 0 }}>
          <path d="M1 1l4 4 4-4" stroke={C.t4} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 199 }} onClick={() => setOpen(false)} />
      )}
      {open && (
        <div style={{ position: 'absolute', top: 'calc(100% + 3px)', left: 0, minWidth: 300, zIndex: 300, background: '#0f0f0f', border: '1px solid #444', boxShadow: '0 20px 60px rgba(0,0,0,.95)', maxHeight: 340, overflowY: 'scroll', overflowX: 'hidden' }}>
          {drivers.map(d => {
            const active = d.driver_ref === value
            return (
              <div key={d.driver_ref} onClick={() => { onChange(d.driver_ref); setOpen(false) }}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid #111', background: active ? `${color}18` : 'transparent', transition: 'background 80ms' }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = '#181818' }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.background = active ? `${color}18` : 'transparent' }}
              >
                <span style={{ fontFamily: mono, fontSize: 12, fontWeight: 700, color: active ? color : C.t3, minWidth: 36, letterSpacing: '0.08em' }}>{d.code}</span>
                <span style={{ fontFamily: ui, fontSize: 13, color: active ? C.t1 : C.t2 }}>{d.name}</span>
                <span style={{ marginLeft: 'auto', fontFamily: mono, fontSize: 10, color: C.t4 }}>{d.constructor}</span>
              </div>
            )
          })}
        </div>
    )}
    </div>
  )
}

/* ── Chart tooltip ───────────────────────────────────────── */
function ChartTip({ active, payload, label, suffix = '' }) {
  if (!active || !payload?.length) return null
  return (
    <div style={{ background: '#111', border: '1px solid #333', padding: '10px 14px', fontFamily: mono, boxShadow: '0 8px 32px rgba(0,0,0,.8)' }}>
      <div style={{ fontSize: 10, letterSpacing: '0.18em', color: C.t4, marginBottom: 8 }}>{label}</div>
      {payload.map(e => (
        <div key={e.dataKey} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: e.color, flexShrink: 0 }} />
          <span style={{ fontSize: 12, color: C.t1, flex: 1 }}>{e.name}</span>
          <span style={{ fontSize: 12, color: C.t2 }}>{e.value != null ? `${Number(e.value).toFixed(0)}${suffix}` : 'DNF'}</span>
        </div>
      ))}
    </div>
  )
}

/* ── Section header ──────────────────────────────────────── */
function SectionHeader({ label, sub }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '18px 24px 14px', borderBottom: `1px solid ${C.border}` }}>
      <span style={{ fontFamily: display, fontSize: 17, fontWeight: 700, letterSpacing: '0.18em', color: C.t1 }}>{label}</span>
      {sub && <span style={{ fontFamily: mono, fontSize: 10, letterSpacing: '0.14em', color: C.t4 }}>{sub}</span>}
    </div>
  )
}

function Panel({ children, style = {} }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, overflow: 'hidden', ...style }}>
      <div style={{ height: 2, background: `linear-gradient(90deg,${C.red},transparent)` }} />
      {children}
    </div>
  )
}

/* ── Main component ──────────────────────────────────────── */
export default function HeadToHead({ onNavigate = () => {} }) {
  const D1_COLOR = '#3b8beb'
  const D2_COLOR = '#e8002d'

  const [seasons,  setSeasons]  = useState([])
  const [year,     setYear]     = useState(2021)
  const [drivers,  setDrivers]  = useState([])
  const [d1Ref,    setD1Ref]    = useState('hamilton')
  const [d2Ref,    setD2Ref]    = useState('max_verstappen')
  const [data,     setData]     = useState(null)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState(null)

  /* load seasons */
  useEffect(() => {
    api.getSeasons().then(d => setSeasons((d.seasons ?? []).filter(s => s.year >= 1980)))
  }, [])

  /* load drivers when year changes */
  useEffect(() => {
    api.getDriversInSeason(year)
      .then(d => { setDrivers(d.drivers ?? []); setData(null) })
      .catch(() => setDrivers([]))
  }, [year])

  /* fetch comparison */
  const fetchH2H = useCallback(async () => {
    if (!d1Ref || !d2Ref || d1Ref === d2Ref) return
    setLoading(true); setError(null); setData(null)
    try {
      const result = await api.getHeadToHead(year, d1Ref, d2Ref)
      setData(result)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [year, d1Ref, d2Ref])

  /* chart data */
  const chartRaces = data?.races ?? []
  const raceLabels = chartRaces.map(r =>
    r.race_name.replace(' Grand Prix', '').replace('Emilia Romagna', 'Imola').replace('São Paulo', 'Brazil')
  )

  const cumulativeData = chartRaces.map((r, i) => ({
    name: raceLabels[i],
    [data?.driver1?.code ?? 'd1']: r.d1_cumulative,
    [data?.driver2?.code ?? 'd2']: r.d2_cumulative,
  }))

  const positionData = chartRaces.map((r, i) => ({
    name: raceLabels[i],
    [data?.driver1?.code ?? 'd1']: r.d1_position,
    [data?.driver2?.code ?? 'd2']: r.d2_position,
  }))

  const deltaData = chartRaces.map((r, i) => ({
    name:  raceLabels[i],
    d1gap: (r.d1_cumulative - r.d2_cumulative),
  }))

  const gridDeltaData = chartRaces.map((r, i) => ({
    name: raceLabels[i],
    [data?.driver1?.code ?? 'd1']: r.d1_grid_delta,
    [data?.driver2?.code ?? 'd2']: r.d2_grid_delta,
  }))

  const s = data?.summary
  const d1 = data?.driver1
  const d2 = data?.driver2

  const yearsList = seasons.map(s => s.year)

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Space+Mono:wght@400;700&family=Inter:wght@300;400;500;600&display=swap');
        *{box-sizing:border-box;margin:0;padding:0}
        body{background:#080808}
        ::-webkit-scrollbar{width:4px}
        ::-webkit-scrollbar-track{background:#080808}
        ::-webkit-scrollbar-thumb{background:#333}
        button{outline:none}
        @keyframes spin{to{transform:rotate(360deg)}}
      `}</style>

      <div style={{ minHeight: '100vh', background: C.bg, backgroundImage: 'repeating-linear-gradient(45deg,transparent,transparent 1px,rgba(255,255,255,.01) 1px,rgba(255,255,255,.01) 2px)', color: C.t1, fontFamily: ui }}>

        {/* ── HEADER ── */}
        <header style={{ position: 'sticky', top: 0, zIndex: 100, background: 'rgba(8,8,8,.97)', backdropFilter: 'blur(16px)', borderBottom: `1px solid ${C.border}` }}>
          <div style={{ maxWidth: 1500, margin: '0 auto', padding: '0 36px', height: 60, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span style={{ fontFamily: display, fontSize: 34, fontWeight: 700, color: C.red, letterSpacing: -1, lineHeight: 1 }}>F1</span>
              <div style={{ width: 1, height: 28, background: '#222' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ fontFamily: display, fontSize: 17, fontWeight: 600, letterSpacing: '0.22em', color: C.t1, lineHeight: 1 }}>ANALYTICS</span>
                <span style={{ fontFamily: mono, fontSize: 9, letterSpacing: '0.12em', color: C.t4, lineHeight: 1 }}>PERFORMANCE INTELLIGENCE PLATFORM</span>
              </div>
            </div>
            <nav style={{ display: 'flex', gap: 2 }}>
              {[['STANDINGS', 'standings', false], ['HEAD-TO-HEAD', 'h2h', true], ['STRATEGY', 'strategy', false], ['QUALIFYING', 'qualifying', false], ['CONSTRUCTORS', 'constructors', false]].map(([label, target, active]) => (
                <span key={label} onClick={() => !active && onNavigate(target)} style={{ fontFamily: mono, fontSize: 11, letterSpacing: '0.14em', padding: '8px 20px', border: '1px solid', borderColor: active ? C.red : 'transparent', background: active ? 'rgba(232,0,45,.1)' : 'transparent', color: active ? C.t1 : C.t4, cursor: active ? 'default' : 'pointer' }}>
                  {label}
                </span>
              ))}
            </nav>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#00c27c', boxShadow: '0 0 8px #00c27c', display: 'inline-block' }} />
              <span style={{ fontFamily: mono, fontSize: 10, letterSpacing: '0.14em', color: C.t3 }}>LIVE DATA</span>
            </div>
          </div>
          <div style={{ height: 2, background: 'linear-gradient(90deg,#e8002d 0%,#5a000f 55%,transparent 100%)' }} />
        </header>

        <main style={{ maxWidth: 1500, margin: '0 auto', padding: '40px 36px 80px' }}>

          {/* Title */}
          <div style={{ paddingBottom: 32, borderBottom: `1px solid #1a1a1a`, marginBottom: 32 }}>
            <span style={{ fontFamily: mono, fontSize: 11, letterSpacing: '0.32em', color: C.red, display: 'block', marginBottom: 6 }}>DRIVER</span>
            <span style={{ fontFamily: display, fontSize: 48, fontWeight: 700, letterSpacing: '0.05em', color: '#ffffff', lineHeight: 1 }}>HEAD-TO-HEAD</span>
          </div>

          {/* Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 32, flexWrap: 'wrap' }}>
            {/* Year */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontFamily: mono, fontSize: 10, letterSpacing: '0.2em', color: C.t3 }}>SEASON</span>
              <select value={year} onChange={e => setYear(Number(e.target.value))} disabled={loading}
                style={{ appearance: 'none', background: '#141414', border: '1px solid #333', color: C.t1, fontFamily: mono, fontSize: 12, padding: '10px 36px 10px 14px', cursor: 'pointer', backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23666' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\")", backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' }}>
                {yearsList.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>

            <div style={{ width: 1, height: 36, background: '#222' }} />

            {/* Driver 1 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontFamily: mono, fontSize: 10, letterSpacing: '0.2em', color: D1_COLOR }}>DRIVER 1</span>
              <DriverSelect drivers={drivers} value={d1Ref} onChange={setD1Ref} disabled={loading} color={D1_COLOR} />
            </div>

            <span style={{ fontFamily: display, fontSize: 22, fontWeight: 700, color: C.t4 }}>VS</span>

            {/* Driver 2 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontFamily: mono, fontSize: 10, letterSpacing: '0.2em', color: D2_COLOR }}>DRIVER 2</span>
              <DriverSelect drivers={drivers} value={d2Ref} onChange={setD2Ref} disabled={loading} color={D2_COLOR} />
            </div>

            <div style={{ width: 1, height: 36, background: '#222' }} />

            {/* Compare button */}
            <button onClick={fetchH2H} disabled={loading || !d1Ref || !d2Ref || d1Ref === d2Ref}
              style={{ padding: '10px 28px', background: loading ? '#1a1a1a' : C.red, border: 'none', color: '#fff', fontFamily: mono, fontSize: 12, fontWeight: 700, letterSpacing: '0.15em', cursor: loading ? 'default' : 'pointer', transition: 'background 150ms', opacity: (!d1Ref || !d2Ref || d1Ref === d2Ref) ? 0.4 : 1 }}>
              {loading ? 'LOADING...' : 'COMPARE →'}
            </button>
          </div>

          {/* Loading spinner */}
          {loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '40px 0', fontFamily: mono, fontSize: 12, letterSpacing: '0.16em', color: C.t3 }}>
              <div style={{ width: 16, height: 16, border: '2px solid #252525', borderTopColor: C.red, borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
              FETCHING COMPARISON DATA...
            </div>
          )}

          {/* Error */}
          {error && !loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 20px', background: 'rgba(232,0,45,.06)', border: '1px solid rgba(232,0,45,.25)', fontFamily: mono, fontSize: 13, color: C.t2 }}>
              <span style={{ color: C.red, fontWeight: 700, fontSize: 11 }}>ERR</span>{error}
            </div>
          )}

          {/* Results */}
          {data && !loading && (
            <>
              {/* Driver banner */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 0, marginBottom: 24, border: `1px solid ${C.border}` }}>
                <div style={{ background: `${D1_COLOR}12`, borderRight: `1px solid ${C.border}`, padding: '24px 28px' }}>
                  <div style={{ fontFamily: mono, fontSize: 11, color: D1_COLOR, letterSpacing: '0.2em', marginBottom: 6 }}>DRIVER 1</div>
                  <div style={{ fontFamily: display, fontSize: 36, fontWeight: 700, color: C.t1, letterSpacing: '0.08em' }}>{d1.code}</div>
                  <div style={{ fontFamily: ui, fontSize: 15, color: C.t2, marginTop: 2 }}>{d1.name}</div>
                  <div style={{ fontFamily: mono, fontSize: 11, color: C.t4, marginTop: 4 }}>{d1.constructor}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 32px', background: C.panel }}>
                  <div style={{ fontFamily: display, fontSize: 13, fontWeight: 700, color: C.t4, letterSpacing: '0.2em' }}>{year}</div>
                  <div style={{ fontFamily: display, fontSize: 28, fontWeight: 700, color: C.t3, margin: '4px 0' }}>VS</div>
                  <div style={{ fontFamily: mono, fontSize: 10, color: C.t4, letterSpacing: '0.15em' }}>{s.races_completed} RACES</div>
                </div>
                <div style={{ background: `${D2_COLOR}12`, borderLeft: `1px solid ${C.border}`, padding: '24px 28px', textAlign: 'right' }}>
                  <div style={{ fontFamily: mono, fontSize: 11, color: D2_COLOR, letterSpacing: '0.2em', marginBottom: 6 }}>DRIVER 2</div>
                  <div style={{ fontFamily: display, fontSize: 36, fontWeight: 700, color: C.t1, letterSpacing: '0.08em' }}>{d2.code}</div>
                  <div style={{ fontFamily: ui, fontSize: 15, color: C.t2, marginTop: 2 }}>{d2.name}</div>
                  <div style={{ fontFamily: mono, fontSize: 11, color: C.t4, marginTop: 4 }}>{d2.constructor}</div>
                </div>
              </div>

              {/* Stat cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, marginBottom: 24, background: C.border }}>
                <Stat label="RACES AHEAD" v1={s.d1_wins} v2={s.d2_wins} c1={D1_COLOR} c2={D2_COLOR} better="higher" format={v => v} />
                <Stat label="TOTAL POINTS" v1={s.d1_points_total} v2={s.d2_points_total} c1={D1_COLOR} c2={D2_COLOR} better="higher" format={v => v.toFixed(0)} />
                <Stat label="AVG FINISH POS" v1={s.d1_avg_position} v2={s.d2_avg_position} c1={D1_COLOR} c2={D2_COLOR} better="lower" format={v => v?.toFixed(2) ?? '—'} />
                <Stat label="DNFs" v1={s.d1_dnf_count} v2={s.d2_dnf_count} c1={D1_COLOR} c2={D2_COLOR} better="lower" format={v => v} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, marginBottom: 24, background: C.border }}>
                <Stat label="AVG POSITIONS GAINED" v1={s.d1_avg_grid_delta} v2={s.d2_avg_grid_delta} c1={D1_COLOR} c2={D2_COLOR} better="higher" format={v => v != null ? (v >= 0 ? `+${v.toFixed(1)}` : v.toFixed(1)) : '—'} />
                <Stat label="BEST FINISH" v1={s.d1_best_finish} v2={s.d2_best_finish} c1={D1_COLOR} c2={D2_COLOR} better="lower" format={v => `P${v}`} />
                <Stat label="POINTS GAP (FINAL)" v1={Math.abs(s.d1_points_total - s.d2_points_total).toFixed(1)} v2="pts" c1={D1_COLOR} c2={D2_COLOR} better="higher" format={v => v} />
                <Stat label="WINNER" v1={s.d1_wins > s.d2_wins ? d1.code : ''} v2={s.d2_wins >= s.d1_wins ? d2.code : ''} c1={D1_COLOR} c2={D2_COLOR} better="higher" format={v => v || '—'} />
              </div>

              {/* Chart 1 — Cumulative points */}
              <Panel style={{ marginBottom: 24 }}>
                <SectionHeader label="CUMULATIVE POINTS" sub="CHAMPIONSHIP TRAJECTORY" />
                <div style={{ padding: '24px 8px 12px' }}>
                  <ResponsiveContainer width="100%" height={340}>
                    <LineChart data={cumulativeData} margin={{ top: 8, right: 24, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: C.t3, fontSize: 10, fontFamily: 'Space Mono' }} axisLine={{ stroke: '#222' }} tickLine={false} angle={-40} textAnchor="end" height={80} interval={0} />
                      <YAxis tick={{ fill: C.t3, fontSize: 11, fontFamily: 'Space Mono' }} axisLine={false} tickLine={false} width={50} />
                      <Tooltip content={<ChartTip suffix=" pts" />} wrapperStyle={{ outline: 'none', border: 'none' }} cursor={{ stroke: 'rgba(255,255,255,.07)', strokeWidth: 1 }} />
                      <Line type="monotone" dataKey={d1.code} stroke={D1_COLOR} strokeWidth={2.5} dot={false} activeDot={{ r: 5, strokeWidth: 0 }} connectNulls name={d1.code} />
                      <Line type="monotone" dataKey={d2.code} stroke={D2_COLOR} strokeWidth={2.5} dot={false} activeDot={{ r: 5, strokeWidth: 0 }} connectNulls name={d2.code} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              {/* Chart 2 — Points gap */}
              <Panel style={{ marginBottom: 24 }}>
                <SectionHeader label="POINTS GAP" sub={`POSITIVE = ${d1.code} LEADS`} />
                <div style={{ padding: '24px 8px 12px' }}>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={deltaData} margin={{ top: 8, right: 24, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: C.t3, fontSize: 10, fontFamily: 'Space Mono' }} axisLine={{ stroke: '#222' }} tickLine={false} angle={-40} textAnchor="end" height={80} interval={0} />
                      <YAxis tick={{ fill: C.t3, fontSize: 11, fontFamily: 'Space Mono' }} axisLine={false} tickLine={false} width={50} />
                      <ReferenceLine y={0} stroke="#333" strokeWidth={1} />
                      <Tooltip wrapperStyle={{ outline: 'none', border: 'none' }} cursor={{ fill: 'rgba(255,255,255,.03)' }}
                        content={({ active, payload, label }) => {
                          if (!active || !payload?.length) return null
                          const v = payload[0].value
                          return (
                            <div style={{ background: '#111', border: '1px solid #333', padding: '10px 14px', fontFamily: mono }}>
                              <div style={{ fontSize: 10, color: C.t4, marginBottom: 6 }}>{label}</div>
                              <div style={{ fontSize: 13, color: v > 0 ? D1_COLOR : D2_COLOR, fontWeight: 700 }}>
                                {v > 0 ? d1.code : d2.code} +{Math.abs(v).toFixed(0)} pts
                              </div>
                            </div>
                          )
                        }}
                      />
                      <Bar dataKey="d1gap" radius={0}>
                        {deltaData.map((entry, i) => (
                          <Cell key={i} fill={entry.d1gap >= 0 ? D1_COLOR : D2_COLOR} fillOpacity={0.85} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              {/* Chart 3 — Finishing positions */}
              <Panel style={{ marginBottom: 24 }}>
                <SectionHeader label="FINISHING POSITIONS" sub="LOWER = BETTER — NULL = DNF" />
                <div style={{ padding: '24px 8px 12px' }}>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={positionData} margin={{ top: 8, right: 24, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: C.t3, fontSize: 10, fontFamily: 'Space Mono' }} axisLine={{ stroke: '#222' }} tickLine={false} angle={-40} textAnchor="end" height={80} interval={0} />
                      <YAxis reversed tick={{ fill: C.t3, fontSize: 11, fontFamily: 'Space Mono' }} axisLine={false} tickLine={false} width={30} domain={[1, 20]} />
                      <Tooltip content={<ChartTip />} wrapperStyle={{ outline: 'none', border: 'none' }} cursor={{ stroke: 'rgba(255,255,255,.07)', strokeWidth: 1 }} />
                      <Line type="monotone" dataKey={d1.code} stroke={D1_COLOR} strokeWidth={2} dot={{ r: 3, fill: D1_COLOR, strokeWidth: 0 }} activeDot={{ r: 5, strokeWidth: 0 }} connectNulls={false} name={d1.code} />
                      <Line type="monotone" dataKey={d2.code} stroke={D2_COLOR} strokeWidth={2} dot={{ r: 3, fill: D2_COLOR, strokeWidth: 0 }} activeDot={{ r: 5, strokeWidth: 0 }} connectNulls={false} name={d2.code} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              {/* Chart 4 — Grid delta */}
              <Panel style={{ marginBottom: 24 }}>
                <SectionHeader label="POSITIONS GAINED / LOST" sub="FROM GRID TO FINISH — POSITIVE = GAINED" />
                <div style={{ padding: '24px 8px 12px' }}>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={gridDeltaData} margin={{ top: 8, right: 24, left: 0, bottom: 0 }} barGap={2}>
                      <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: C.t3, fontSize: 10, fontFamily: 'Space Mono' }} axisLine={{ stroke: '#222' }} tickLine={false} angle={-40} textAnchor="end" height={80} interval={0} />
                      <YAxis tick={{ fill: C.t3, fontSize: 11, fontFamily: 'Space Mono' }} axisLine={false} tickLine={false} width={30} />
                      <ReferenceLine y={0} stroke="#333" strokeWidth={1} />
                      <Tooltip content={<ChartTip suffix=" pos" />} wrapperStyle={{ outline: 'none', border: 'none' }} cursor={{ fill: 'rgba(255,255,255,.03)' }} />
                      <Bar dataKey={d1.code} fill={D1_COLOR} fillOpacity={0.8} radius={0} name={d1.code} />
                      <Bar dataKey={d2.code} fill={D2_COLOR} fillOpacity={0.8} radius={0} name={d2.code} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              {/* Race-by-race table */}
              <Panel>
                <SectionHeader label="RACE BY RACE" sub={`${d1.code} VS ${d2.code} — ${year}`} />
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 700 }}>
                    <thead>
                      <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                        {['RND', 'RACE', `${d1?.code ?? 'D1'} POS`, `${d2?.code ?? 'D2'} POS`, `${d1?.code ?? 'D1'} PTS`, `${d2?.code ?? 'D2'} PTS`, 'GAP', 'AHEAD'].map(h => (
                          <th key={h} style={{ fontFamily: mono, fontSize: 9, fontWeight: 400, letterSpacing: '0.2em', color: C.t4, textAlign: 'left', padding: '10px 20px' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {chartRaces.map((r, i) => {
                        const gap = (r.d1_cumulative - r.d2_cumulative).toFixed(0)
                        const ahead = r.d1_cumulative > r.d2_cumulative ? d1.code : r.d2_cumulative > r.d1_cumulative ? d2.code : '='
                        const aheadColor = ahead === d1.code ? D1_COLOR : ahead === d2.code ? D2_COLOR : C.t4
                        return (
                          <tr key={i} style={{ borderBottom: '1px solid #0f0f0f' }}
                            onMouseEnter={e => e.currentTarget.style.background = '#111'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                          >
                            <td style={{ padding: '11px 20px', fontFamily: mono, fontSize: 11, color: C.t4 }}>{r.round}</td>
                            <td style={{ padding: '11px 20px', fontFamily: ui, fontSize: 13, color: C.t2 }}>
                              {r.race_name.replace(' Grand Prix', '').replace('Emilia Romagna', 'Imola').replace('São Paulo', 'Brazil')}
                            </td>
                            <td style={{ padding: '11px 20px', fontFamily: mono, fontSize: 13, fontWeight: 700, color: r.d1_dnf ? '#ff4444' : r.d1_position === 1 ? D1_COLOR : C.t2 }}>
                              {r.d1_dnf ? 'DNF' : `P${r.d1_position}`}
                            </td>
                            <td style={{ padding: '11px 20px', fontFamily: mono, fontSize: 13, fontWeight: 700, color: r.d2_dnf ? '#ff4444' : r.d2_position === 1 ? D2_COLOR : C.t2 }}>
                              {r.d2_dnf ? 'DNF' : `P${r.d2_position}`}
                            </td>
                            <td style={{ padding: '11px 20px', fontFamily: mono, fontSize: 12, color: C.t3 }}>{r.d1_points.toFixed(0)}</td>
                            <td style={{ padding: '11px 20px', fontFamily: mono, fontSize: 12, color: C.t3 }}>{r.d2_points.toFixed(0)}</td>
                            <td style={{ padding: '11px 20px', fontFamily: mono, fontSize: 12, color: Number(gap) > 0 ? D1_COLOR : Number(gap) < 0 ? D2_COLOR : C.t4 }}>
                              {Number(gap) > 0 ? `+${gap}` : gap}
                            </td>
                            <td style={{ padding: '11px 20px', fontFamily: mono, fontSize: 12, fontWeight: 700, color: aheadColor }}>{ahead}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          )}
        </main>
      </div>
    </>
  )
}