import { useState, useEffect, useCallback, useRef } from 'react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { api } from '../api/client'

const COLORS = ['#e8002d','#3b8beb','#f5c518','#00c27c','#ff6b2b','#b44fff','#00cdd6','#ff3fa4','#8fff47','#ff9f1c','#f06292','#80deea']
const mono    = "'Space Mono','Courier New',monospace"
const display = "'Oswald','Arial Narrow',Arial,sans-serif"
const ui      = "'Inter','Segoe UI',Arial,sans-serif"

/* colour tokens — all in one place, never hunt again */
const C = {
  bg:        '#080808',
  panel:     '#0a0a0a',
  panelBorder:'#1e1e1e',
  red:       '#e8002d',
  /* text */
  t1:  '#f0f0f0',   /* primary   — headings, values           */
  t2:  '#cccccc',   /* secondary — driver names, body          */
  t3:  '#999999',   /* tertiary  — labels, axis ticks          */
  t4:  '#666666',   /* muted     — "click to toggle", sub-text */
  t5:  '#444444',   /* very muted— gap column, dividers        */
}

/* ── Tooltip ─────────────────────────────────────────────── */
function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const sorted = [...payload].sort((a,b) => b.value - a.value)
  return (
    <div style={{ background:'#111', border:'1px solid #333', minWidth:200, fontFamily:mono, boxShadow:'0 12px 40px rgba(0,0,0,.9)' }}>
      <div style={{ fontSize:10, letterSpacing:'0.18em', color:C.t3, padding:'9px 14px', borderBottom:'1px solid #1e1e1e', background:'#181818' }}>
        ROUND {label}
      </div>
      {sorted.map(e => (
        <div key={e.dataKey} style={{ display:'flex', alignItems:'center', gap:10, padding:'6px 14px', borderBottom:'1px solid #0d0d0d' }}>
          <span style={{ width:8, height:8, borderRadius:'50%', background:e.color, flexShrink:0 }} />
          <span style={{ fontSize:12, fontWeight:700, color:C.t1, flex:1, letterSpacing:'0.06em' }}>{e.dataKey}</span>
          <span style={{ fontSize:12, color:C.t2 }}>{Number(e.value).toFixed(0)} <span style={{color:C.t4}}>pts</span></span>
        </div>
      ))}
    </div>
  )
}

/* ── Season Dropdown ─────────────────────────────────────── */
function SeasonDropdown({ seasons, value, onChange, disabled }) {
  const [open, setOpen] = useState(false)
  const ref = useRef()
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])
  const selected = seasons.find(s => s.year === value)
  return (
    <div ref={ref} style={{ position:'relative', userSelect:'none' }}>
      <button onClick={() => !disabled && setOpen(o => !o)} style={{
        display:'flex', alignItems:'center', gap:12, padding:'10px 16px', minWidth:170,
        background:'#141414', border:`1px solid ${open ? C.red : '#333'}`,
        cursor:'pointer', transition:'border-color 120ms', fontFamily:display, color:C.t1,
      }}>
        <span style={{ background:C.red, color:'#fff', fontFamily:display, fontWeight:700, fontSize:13, padding:'2px 8px', letterSpacing:'0.1em' }}>
          {selected?.year ?? '—'}
        </span>
        <span style={{ flex:1, textAlign:'left', fontSize:13, color:C.t3, letterSpacing:'0.05em', fontFamily:mono }}>FORMULA 1</span>
        <svg width="10" height="6" viewBox="0 0 10 6" fill="none" style={{ transform:open?'rotate(180deg)':'none', transition:'transform 200ms', flexShrink:0 }}>
          <path d="M1 1l4 4 4-4" stroke={C.t4} strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </button>
      {open && (
        <div style={{ position:'absolute', top:'calc(100% + 4px)', left:0, right:0, zIndex:200, background:'#0f0f0f', border:'1px solid #333', boxShadow:'0 16px 48px rgba(0,0,0,.9)', maxHeight:320, overflowY:'auto' }}>
          {seasons.map(s => {
            const active = s.year === value
            return (
              <div key={s.year} onClick={() => { onChange(s.year); setOpen(false) }}
                style={{ display:'flex', alignItems:'center', gap:12, padding:'11px 16px', cursor:'pointer', borderBottom:'1px solid #111', background:active?'rgba(232,0,45,.1)':'transparent', transition:'background 80ms' }}
                onMouseEnter={e => { if(!active) e.currentTarget.style.background='#181818' }}
                onMouseLeave={e => { if(!active) e.currentTarget.style.background=active?'rgba(232,0,45,.1)':'transparent' }}
              >
                {active
                  ? <svg width="10" height="8" viewBox="0 0 10 8" fill="none" style={{flexShrink:0}}><path d="M1 4l3 3 5-6" stroke={C.red} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  : <span style={{width:10,flexShrink:0}}/>
                }
                <span style={{ fontFamily:display, fontWeight:700, fontSize:13, letterSpacing:'0.08em', padding:'2px 8px', background:active?C.red:'#1e1e1e', color:active?'#fff':C.t3 }}>
                  {s.year}
                </span>
                <span style={{ fontFamily:mono, fontSize:11, color:active?C.t2:C.t4, letterSpacing:'0.04em' }}>FORMULA 1</span>
                {s.year === seasons[0]?.year && <span style={{ marginLeft:'auto', fontFamily:mono, fontSize:9, color:C.red, letterSpacing:'0.1em' }}>LATEST</span>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ── Main ────────────────────────────────────────────────── */
export default function StandingsTrend({ onNavigate = () => {} }) {
  const [seasons,   setSeasons]   = useState([])
  const [year,      setYear]      = useState(2025)
  const [chartData, setChartData] = useState([])
  const [drivers,   setDrivers]   = useState([])
  const [visible,   setVisible]   = useState(new Set())
  const [loading,   setLoading]   = useState(false)
  const [error,     setError]     = useState(null)
  const [progress,  setProgress]  = useState({ done:0, total:0 })

  useEffect(() => {
    api.getSeasons()
      .then(d => setSeasons((d.seasons ?? []).filter(s => s.year >= 1980)))
      .catch(e => setError(e.message))
  }, [])

  const loadTrend = useCallback(async yr => {
    setLoading(true); setError(null); setChartData([]); setDrivers([])
    setProgress({ done:0, total:0 })
    try {
      /* ── Step 1: get ALL races (not just completed) then filter client-side.
         This avoids missing races where DB status might be stale. */
      const racesData = await api.getRaces(yr)
      const allRaces  = racesData?.races ?? []
      /* Only attempt standings for completed races */
      const completed = allRaces.filter(r => r.status === 'completed')
      if (!completed.length) { setError(`No completed races for ${yr}`); return }

      setProgress({ done:0, total:completed.length })

      const results = await Promise.all(
        completed.map(r =>
          api.getStandings(yr, r.round)
            .then(d  => { setProgress(p => ({ ...p, done:p.done+1 })); return { round:r.round, name:r.name, data:d } })
            .catch(() => { setProgress(p => ({ ...p, done:p.done+1 })); return null })
        )
      )

      const valid = results.filter(Boolean).sort((a,b) => a.round - b.round)
      if (!valid.length) { setError('No standings data available'); return }

      const finalDs = valid[valid.length-1]?.data?.driver_standings ?? []
      const allDrivers = finalDs.map((d,i) => ({
        code:  d.driver_code ?? d.driver_name.split(' ').pop().slice(0,3).toUpperCase(),
        name:  d.driver_name,
        color: COLORS[i % COLORS.length],
      }))

      const rows = valid.map(({ round, name, data }) => {
        const row = {
          round,
          label: name
            .replace(' Grand Prix','')
            .replace('Emilia Romagna','Imola')
            .replace('São Paulo','Brazil')
            .replace('United States','COTA')
            .replace('Las Vegas','Las Vegas'),
        }
        ;(data?.driver_standings ?? []).forEach(d => {
          const code = d.driver_code ?? d.driver_name.split(' ').pop().slice(0,3).toUpperCase()
          row[code] = d.points
        })
        return row
      })

      setChartData(rows)
      setDrivers(allDrivers)
      setVisible(new Set(allDrivers.slice(0,5).map(d => d.code)))
    } catch(e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadTrend(year) }, [year, loadTrend])

  const toggle = useCallback(code => {
    setVisible(prev => {
      const next = new Set(prev)
      if (next.has(code)) { if (next.size === 1) return prev; next.delete(code) }
      else next.add(code)
      return next
    })
  }, [])

  const finalTable = chartData.length
    ? drivers.map(d => ({ ...d, points: chartData[chartData.length-1][d.code] ?? 0 })).sort((a,b) => b.points - a.points)
    : []

  const pct = progress.total ? (progress.done / progress.total) * 100 : 0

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
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
      `}</style>

      <div style={{ minHeight:'100vh', background:C.bg, backgroundImage:'repeating-linear-gradient(45deg,transparent,transparent 1px,rgba(255,255,255,.01) 1px,rgba(255,255,255,.01) 2px)', color:C.t1, fontFamily:ui }}>

        {/* ── HEADER ── */}
        <header style={{ position:'sticky', top:0, zIndex:100, background:'rgba(8,8,8,.97)', backdropFilter:'blur(16px)', borderBottom:'1px solid #1e1e1e' }}>
          <div style={{ maxWidth:1500, margin:'0 auto', padding:'0 36px', height:60, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
            <div style={{ display:'flex', alignItems:'center', gap:16 }}>
              <span style={{ fontFamily:display, fontSize:34, fontWeight:700, color:C.red, letterSpacing:-1, lineHeight:1 }}>F1</span>
              <div style={{ width:1, height:28, background:'#222' }} />
              <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
                <span style={{ fontFamily:display, fontSize:17, fontWeight:600, letterSpacing:'0.22em', color:C.t1, lineHeight:1 }}>ANALYTICS</span>
                <span style={{ fontFamily:mono, fontSize:9, letterSpacing:'0.12em', color:C.t4, lineHeight:1 }}>PERFORMANCE INTELLIGENCE PLATFORM</span>
              </div>
            </div>
            <nav style={{ display:'flex', gap:2 }}>
              {[['STANDINGS','standings',true],['HEAD-TO-HEAD','h2h',false],['STRATEGY','strategy',false],['QUALIFYING','qualifying',false],['CONSTRUCTORS','constructors',false]].map(([label,target,active]) => (
                <span key={label} onClick={() => !active && onNavigate(target)} style={{ fontFamily:mono, fontSize:11, letterSpacing:'0.14em', padding:'8px 20px', border:'1px solid', borderColor:active?C.red:'transparent', background:active?'rgba(232,0,45,.1)':'transparent', color:active?C.t1:C.t4, cursor:active?'default':'pointer' }}>
                  {label}
                </span>
              ))}
            </nav>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <span style={{ width:7, height:7, borderRadius:'50%', background:'#00c27c', boxShadow:'0 0 8px #00c27c', display:'inline-block', animation:'pulse 2s ease-in-out infinite' }} />
              <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.14em', color:C.t3 }}>LIVE DATA</span>
            </div>
          </div>
          <div style={{ height:2, background:'linear-gradient(90deg,#e8002d 0%,#5a000f 55%,transparent 100%)' }} />
        </header>

        <main style={{ maxWidth:1500, margin:'0 auto', padding:'40px 36px 80px' }}>

          {/* Title + dropdown */}
          <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'space-between', paddingBottom:32, borderBottom:'1px solid #1a1a1a', marginBottom:32 }}>
            <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
              <span style={{ fontFamily:mono, fontSize:11, letterSpacing:'0.32em', color:C.red }}>CHAMPIONSHIP</span>
              <span style={{ fontFamily:display, fontSize:48, fontWeight:700, letterSpacing:'0.05em', color:'#ffffff', lineHeight:1 }}>POINTS TRAJECTORY</span>
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:14 }}>
              <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.22em', color:C.t3 }}>SEASON</span>
              <SeasonDropdown seasons={seasons} value={year} onChange={setYear} disabled={loading} />
            </div>
          </div>

          {/* Progress */}
          {loading && (
            <div style={{ marginBottom:28 }}>
              <div style={{ height:2, background:'#141414', position:'relative', overflow:'hidden' }}>
                <div style={{ position:'absolute', left:0, top:0, height:'100%', width:`${pct}%`, background:C.red, transition:'width 200ms ease' }} />
              </div>
              <div style={{ marginTop:12, display:'flex', alignItems:'center', gap:10 }}>
                <div style={{ width:14, height:14, border:'2px solid #252525', borderTopColor:C.red, borderRadius:'50%', animation:'spin 0.7s linear infinite' }} />
                <span style={{ fontFamily:mono, fontSize:11, letterSpacing:'0.16em', color:C.t3 }}>
                  LOADING ROUND {progress.done} / {progress.total}
                </span>
              </div>
            </div>
          )}

          {/* Error */}
          {error && !loading && (
            <div style={{ display:'flex', alignItems:'center', gap:14, padding:'14px 20px', background:'rgba(232,0,45,.06)', border:'1px solid rgba(232,0,45,.25)', fontFamily:mono, fontSize:13, color:C.t2 }}>
              <span style={{ color:C.red, fontWeight:700, fontSize:11, letterSpacing:'0.1em' }}>ERR</span>
              {error}
            </div>
          )}

          {!loading && !error && chartData.length > 0 && (
            <>
              {/* Driver pills */}
              <div style={{ display:'flex', alignItems:'center', gap:16, flexWrap:'wrap', padding:'14px 20px', background:C.panel, border:`1px solid ${C.panelBorder}`, marginBottom:20 }}>
                <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.22em', color:C.t3, flexShrink:0 }}>DRIVERS</span>
                <div style={{ display:'flex', flexWrap:'wrap', gap:6, flex:1 }}>
                  {drivers.map(d => {
                    const on = visible.has(d.code)
                    return (
                      <button key={d.code} onClick={() => toggle(d.code)} style={{
                        display:'flex', alignItems:'center', gap:8, padding:'6px 14px',
                        border:`1px solid ${on ? d.color : '#2a2a2a'}`,
                        background: on ? `${d.color}22` : 'transparent',
                        cursor:'pointer', transition:'all 130ms ease',
                        fontFamily:mono, fontSize:11, fontWeight:700,
                        letterSpacing:'0.08em', color: on ? C.t1 : C.t3,
                      }}>
                        <span style={{ width:8, height:8, borderRadius:'50%', background: on ? d.color : '#333', flexShrink:0, transition:'background 130ms' }} />
                        {d.code}
                      </button>
                    )
                  })}
                </div>
                <span style={{ fontFamily:mono, fontSize:9, letterSpacing:'0.1em', color:C.t4, flexShrink:0 }}>CLICK TO TOGGLE</span>
              </div>

              {/* Chart */}
              <div style={{ background:C.panel, border:`1px solid ${C.panelBorder}`, marginBottom:24, overflow:'hidden' }}>
                <div style={{ height:3, background:'linear-gradient(90deg,#e8002d,#e8002d 40%,transparent)' }} />
                <div style={{ padding:'28px 4px 12px' }}>
                  <ResponsiveContainer width="100%" height={440}>
                    <LineChart data={chartData} margin={{ top:8, right:28, left:0, bottom:0 }}>
                      <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill:C.t3, fontSize:10, fontFamily:'Space Mono,Courier New,monospace' }}
                        axisLine={{ stroke:'#222' }} tickLine={false}
                        angle={-45} textAnchor="end" height={100} interval={0}
                      />
                      <YAxis
                        tick={{ fill:C.t3, fontSize:11, fontFamily:'Space Mono,Courier New,monospace' }}
                        axisLine={false} tickLine={false} width={52}
                      />
                      <Tooltip
                        content={<CustomTooltip />}
                        cursor={{ stroke:'rgba(255,255,255,.07)', strokeWidth:1 }}
                        wrapperStyle={{ outline:'none', border:'none' }}
                      />
                      {drivers.map(d => visible.has(d.code) && (
                        <Line key={d.code} type="monotone" dataKey={d.code}
                          stroke={d.color} strokeWidth={2.5}
                          dot={false} activeDot={{ r:5, strokeWidth:0, fill:d.color }}
                          connectNulls
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Standings table */}
              <div style={{ background:C.panel, border:`1px solid ${C.panelBorder}`, overflow:'hidden' }}>
                <div style={{ height:3, background:'linear-gradient(90deg,#e8002d,transparent)' }} />
                <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', padding:'20px 28px 16px', borderBottom:'1px solid #1a1a1a' }}>
                  <span style={{ fontFamily:display, fontSize:22, fontWeight:700, letterSpacing:'0.18em', color:'#ffffff' }}>FINAL STANDINGS — {year}</span>
                  <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.16em', color:C.t3 }}>AFTER ROUND {chartData[chartData.length-1]?.round}</span>
                </div>
                <table style={{ width:'100%', borderCollapse:'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom:'1px solid #1a1a1a' }}>
                      {[['POS','left'],['DRIVER','left'],['PTS','right'],['GAP','right']].map(([h,align]) => (
                        <th key={h} style={{ fontFamily:mono, fontSize:10, fontWeight:400, letterSpacing:'0.22em', color:C.t3, textAlign:align, padding:'10px 28px' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {finalTable.map((d,i) => {
                      const gap = i === 0 ? '—' : `−${(finalTable[0].points - d.points).toFixed(0)}`
                      const on  = visible.has(d.code)
                      return (
                        <tr key={d.code} onClick={() => toggle(d.code)}
                          style={{ borderBottom:'1px solid #0f0f0f', cursor:'pointer', background:on?'rgba(255,255,255,.018)':'transparent', transition:'background 100ms' }}
                          onMouseEnter={e => { if(!on) e.currentTarget.style.background='#111' }}
                          onMouseLeave={e => { if(!on) e.currentTarget.style.background='transparent' }}
                        >
                          <td style={{ padding:'13px 28px', width:72 }}>
                            <div style={{ display:'flex', alignItems:'center', gap:11, fontFamily:mono, fontSize:13, color:C.t3 }}>
                              <span style={{ width:9, height:9, borderRadius:'50%', border:`1.5px solid ${d.color}`, background:on?d.color:'transparent', display:'inline-block', flexShrink:0, transition:'background 130ms' }} />
                              {i+1}
                            </div>
                          </td>
                          <td style={{ padding:'13px 28px' }}>
                            <span style={{ fontFamily:mono, fontSize:13, fontWeight:700, color:C.t1, letterSpacing:'0.07em', minWidth:44, display:'inline-block' }}>{d.code}</span>
                            <span style={{ fontFamily:ui, fontSize:14, color:C.t2, fontWeight:400, marginLeft:14 }}>{d.name}</span>
                          </td>
                          <td style={{ padding:'13px 28px', fontFamily:mono, fontSize:17, fontWeight:700, color:i===0?C.red:C.t1, textAlign:'right' }}>
                            {d.points.toFixed(0)}
                          </td>
                          <td style={{ padding:'13px 28px', fontFamily:mono, fontSize:12, color:C.t4, textAlign:'right' }}>
                            {gap}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </main>
      </div>
    </>
  )
}