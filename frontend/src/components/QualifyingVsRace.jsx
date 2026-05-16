import { useState, useEffect, useCallback } from 'react'
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts'
import { api } from '../api/client'

const mono = "'Space Mono','Courier New',monospace"
const display = "'Oswald','Arial Narrow',Arial,sans-serif"
const ui = "'Inter','Segoe UI',Arial,sans-serif"
const C = { bg:'#080808', panel:'#0a0a0a', border:'#1e1e1e', red:'#e8002d', t1:'#f0f0f0', t2:'#cccccc', t3:'#999999', t4:'#666666' }
const COLORS = ['#e8002d','#3b8beb','#f5c518','#00c27c','#ff6b2b','#b44fff','#00cdd6','#ff3fa4','#8fff47','#ff9f1c','#f06292','#80deea',
  '#e57373','#4fc3f7','#fff176','#81c784','#ffab91','#ce93d8','#4dd0e1','#f48fb1','#aed581','#ffcc80']

const NAV = [['STANDINGS','standings'],['HEAD-TO-HEAD','h2h'],['STRATEGY','strategy'],['QUALIFYING','qualifying'],['CONSTRUCTORS','constructors']]

function Panel({ children, style = {} }) {
  return (
    <div style={{ background:C.panel, border:`1px solid ${C.border}`, overflow:'hidden', ...style }}>
      <div style={{ height:2, background:`linear-gradient(90deg,${C.red},transparent)` }} />
      {children}
    </div>
  )
}

function SectionHeader({ label, sub }) {
  return (
    <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', padding:'18px 24px 14px', borderBottom:`1px solid ${C.border}` }}>
      <span style={{ fontFamily:display, fontSize:17, fontWeight:700, letterSpacing:'0.18em', color:C.t1 }}>{label}</span>
      {sub && <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.14em', color:C.t4 }}>{sub}</span>}
    </div>
  )
}

/* Custom scatter tooltip */
function ScatterTip({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0]?.payload
  if (!d) return null
  return (
    <div style={{ background:'#111', border:'1px solid #333', padding:'10px 14px', fontFamily:mono, boxShadow:'0 8px 32px rgba(0,0,0,.8)' }}>
      <div style={{ fontSize:10, letterSpacing:'0.18em', color:C.t4, marginBottom:6 }}>{d.driverCode} — {d.raceName}</div>
      <div style={{ display:'flex', gap:16 }}>
        <div><span style={{ fontSize:9, color:C.t4 }}>GRID </span><span style={{ fontSize:13, color:C.t1, fontWeight:700 }}>P{d.grid}</span></div>
        <div><span style={{ fontSize:9, color:C.t4 }}>FINISH </span><span style={{ fontSize:13, color:C.t1, fontWeight:700 }}>P{d.finish}</span></div>
        <div><span style={{ fontSize:9, color:C.t4 }}>DELTA </span><span style={{ fontSize:13, color:d.delta > 0 ? '#00c27c' : d.delta < 0 ? '#ff4444' : C.t3, fontWeight:700 }}>{d.delta > 0 ? '+' : ''}{d.delta}</span></div>
      </div>
    </div>
  )
}

export default function QualifyingVsRace({ onNavigate = () => {} }) {
  const [seasons, setSeasons] = useState([])
  const [year, setYear] = useState(2024)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [visible, setVisible] = useState(new Set())

  useEffect(() => { api.getSeasons().then(d => setSeasons((d.seasons ?? []).filter(s => s.year >= 1980))) }, [])

  const loadData = useCallback(async (yr) => {
    setLoading(true); setError(null); setData(null)
    try {
      const result = await api.getQualifyingVsRace(yr)
      setData(result)
      setVisible(new Set(result.drivers.slice(0, 6).map(d => d.driver_code)))
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { loadData(year) }, [year, loadData])

  const toggle = useCallback(code => {
    setVisible(prev => {
      const next = new Set(prev)
      if (next.has(code)) { if (next.size === 1) return prev; next.delete(code) }
      else next.add(code)
      return next
    })
  }, [])

  const drivers = data?.drivers ?? []
  const yearsList = seasons.map(s => s.year)

  // Build scatter data: one point per (grid, finish) per visible driver
  const scatterSeries = drivers.filter(d => visible.has(d.driver_code)).map((d, i) => {
    const points = d.races
      .filter(r => r.grid && r.grid > 0 && r.position)
      .map(r => ({ grid: r.grid, finish: r.position, delta: r.delta, driverCode: d.driver_code, raceName: r.race_name.replace(' Grand Prix', '') }))
    return { code: d.driver_code, color: COLORS[drivers.indexOf(d) % COLORS.length], points }
  })

  // Summary for averages scatter
  const avgData = drivers.filter(d => visible.has(d.driver_code) && d.avg_grid && d.avg_finish)
    .map((d, i) => ({ grid: d.avg_grid, finish: d.avg_finish, delta: d.avg_delta, driverCode: d.driver_code, raceName: 'SEASON AVG', color: COLORS[drivers.indexOf(d) % COLORS.length] }))

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Space+Mono:wght@400;700&family=Inter:wght@300;400;500;600&display=swap');
        *{box-sizing:border-box;margin:0;padding:0} body{background:#080808}
        ::-webkit-scrollbar{width:4px} ::-webkit-scrollbar-track{background:#080808} ::-webkit-scrollbar-thumb{background:#333}
        button{outline:none} @keyframes spin{to{transform:rotate(360deg)}}
      `}</style>

      <div style={{ minHeight:'100vh', background:C.bg, backgroundImage:'repeating-linear-gradient(45deg,transparent,transparent 1px,rgba(255,255,255,.01) 1px,rgba(255,255,255,.01) 2px)', color:C.t1, fontFamily:ui }}>

        {/* HEADER */}
        <header style={{ position:'sticky', top:0, zIndex:100, background:'rgba(8,8,8,.97)', backdropFilter:'blur(16px)', borderBottom:`1px solid ${C.border}` }}>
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
              {NAV.map(([label, target]) => {
                const active = target === 'qualifying'
                return <span key={label} onClick={() => !active && onNavigate(target)} style={{ fontFamily:mono, fontSize:11, letterSpacing:'0.14em', padding:'8px 16px', border:'1px solid', borderColor:active?C.red:'transparent', background:active?'rgba(232,0,45,.1)':'transparent', color:active?C.t1:C.t4, cursor:active?'default':'pointer' }}>{label}</span>
              })}
            </nav>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <span style={{ width:7, height:7, borderRadius:'50%', background:'#00c27c', boxShadow:'0 0 8px #00c27c', display:'inline-block' }} />
              <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.14em', color:C.t3 }}>LIVE DATA</span>
            </div>
          </div>
          <div style={{ height:2, background:'linear-gradient(90deg,#e8002d 0%,#5a000f 55%,transparent 100%)' }} />
        </header>

        <main style={{ maxWidth:1500, margin:'0 auto', padding:'40px 36px 80px' }}>

          {/* Title + year */}
          <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'space-between', paddingBottom:32, borderBottom:'1px solid #1a1a1a', marginBottom:32 }}>
            <div>
              <span style={{ fontFamily:mono, fontSize:11, letterSpacing:'0.32em', color:C.red, display:'block', marginBottom:6 }}>GRID VS FINISH</span>
              <span style={{ fontFamily:display, fontSize:48, fontWeight:700, letterSpacing:'0.05em', color:'#ffffff', lineHeight:1 }}>QUALIFYING PERFORMANCE</span>
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.2em', color:C.t3 }}>SEASON</span>
              <select value={year} onChange={e => setYear(Number(e.target.value))} disabled={loading}
                style={{ appearance:'none', background:'#141414', border:'1px solid #333', color:C.t1, fontFamily:mono, fontSize:12, padding:'10px 36px 10px 14px', cursor:'pointer', backgroundImage:"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23666' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\")", backgroundRepeat:'no-repeat', backgroundPosition:'right 10px center' }}>
                {yearsList.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </div>

          {loading && (
            <div style={{ display:'flex', alignItems:'center', gap:12, padding:'40px 0', fontFamily:mono, fontSize:12, letterSpacing:'0.16em', color:C.t3 }}>
              <div style={{ width:16, height:16, border:'2px solid #252525', borderTopColor:C.red, borderRadius:'50%', animation:'spin 0.7s linear infinite' }} />
              LOADING QUALIFYING DATA...
            </div>
          )}

          {error && !loading && (
            <div style={{ display:'flex', alignItems:'center', gap:14, padding:'14px 20px', background:'rgba(232,0,45,.06)', border:'1px solid rgba(232,0,45,.25)', fontFamily:mono, fontSize:13, color:C.t2 }}>
              <span style={{ color:C.red, fontWeight:700, fontSize:11 }}>ERR</span>{error}
            </div>
          )}

          {data && !loading && (
            <>
              {/* Explanation banner */}
              <div style={{ padding:'16px 24px', background:'rgba(59,139,235,.06)', border:'1px solid rgba(59,139,235,.2)', marginBottom:20, fontFamily:ui, fontSize:13, color:C.t2, lineHeight:1.6 }}>
                <strong style={{ color:'#3b8beb' }}>How to read:</strong> Each dot = one race result. The <span style={{ color:'#f5c518' }}>diagonal line</span> = no change from grid.
                Dots <strong style={{ color:'#00c27c' }}>below the line</strong> = gained positions (overperformer). Dots <strong style={{ color:'#ff4444' }}>above the line</strong> = lost positions.
              </div>

              {/* Driver pills */}
              <div style={{ display:'flex', alignItems:'center', gap:16, flexWrap:'wrap', padding:'14px 20px', background:C.panel, border:`1px solid ${C.border}`, marginBottom:20 }}>
                <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.22em', color:C.t3, flexShrink:0 }}>DRIVERS</span>
                <div style={{ display:'flex', flexWrap:'wrap', gap:6, flex:1 }}>
                  {drivers.map((d, i) => {
                    const on = visible.has(d.driver_code)
                    const col = COLORS[i % COLORS.length]
                    return (
                      <button key={d.driver_code} onClick={() => toggle(d.driver_code)} style={{
                        display:'flex', alignItems:'center', gap:8, padding:'6px 14px',
                        border:`1px solid ${on ? col : '#2a2a2a'}`, background:on ? `${col}22` : 'transparent',
                        cursor:'pointer', transition:'all 130ms', fontFamily:mono, fontSize:11, fontWeight:700,
                        letterSpacing:'0.08em', color:on ? C.t1 : C.t3,
                      }}>
                        <span style={{ width:8, height:8, borderRadius:'50%', background:on ? col : '#333', flexShrink:0 }} />
                        {d.driver_code || '???'}
                      </button>
                    )
                  })}
                </div>
                <span style={{ fontFamily:mono, fontSize:9, letterSpacing:'0.1em', color:C.t4 }}>CLICK TO TOGGLE</span>
              </div>

              {/* Scatter Chart */}
              <Panel style={{ marginBottom:24 }}>
                <SectionHeader label="GRID VS FINISH POSITION" sub="BELOW DIAGONAL = GAINED POSITIONS" />
                <div style={{ padding:'24px 8px 12px' }}>
                  <ResponsiveContainer width="100%" height={500}>
                    <ScatterChart margin={{ top:20, right:30, left:10, bottom:10 }}>
                      <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" />
                      <XAxis type="number" dataKey="grid" name="Grid" domain={[1, 20]} tick={{ fill:C.t3, fontSize:11, fontFamily:'Space Mono' }} axisLine={{ stroke:'#222' }} tickLine={false} label={{ value:'GRID POSITION', position:'insideBottom', offset:-4, fill:C.t4, fontSize:9, fontFamily:'Space Mono', letterSpacing:'0.15em' }} />
                      <YAxis type="number" dataKey="finish" name="Finish" domain={[1, 20]} reversed tick={{ fill:C.t3, fontSize:11, fontFamily:'Space Mono' }} axisLine={false} tickLine={false} width={40} label={{ value:'FINISH POSITION', angle:-90, position:'insideLeft', fill:C.t4, fontSize:9, fontFamily:'Space Mono', letterSpacing:'0.15em' }} />
                      <Tooltip content={<ScatterTip />} wrapperStyle={{ outline:'none', border:'none' }} cursor={false} />
                      {/* Diagonal reference line: grid = finish */}
                      <ReferenceLine segment={[{ x:1, y:1 }, { x:20, y:20 }]} stroke="#f5c518" strokeWidth={1.5} strokeDasharray="4 4" strokeOpacity={0.5} />
                      {scatterSeries.map(s => (
                        <Scatter key={s.code} name={s.code} data={s.points} fill={s.color} fillOpacity={0.75} r={5} />
                      ))}
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              {/* Season averages scatter */}
              <Panel style={{ marginBottom:24 }}>
                <SectionHeader label="SEASON AVERAGES" sub="AVG GRID VS AVG FINISH — OVERPERFORMERS BELOW THE LINE" />
                <div style={{ padding:'24px 8px 12px' }}>
                  <ResponsiveContainer width="100%" height={400}>
                    <ScatterChart margin={{ top:20, right:30, left:10, bottom:10 }}>
                      <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" />
                      <XAxis type="number" dataKey="grid" name="Avg Grid" domain={[1, 20]} tick={{ fill:C.t3, fontSize:11, fontFamily:'Space Mono' }} axisLine={{ stroke:'#222' }} tickLine={false} label={{ value:'AVG GRID', position:'insideBottom', offset:-4, fill:C.t4, fontSize:9, fontFamily:'Space Mono' }} />
                      <YAxis type="number" dataKey="finish" name="Avg Finish" domain={[1, 20]} reversed tick={{ fill:C.t3, fontSize:11, fontFamily:'Space Mono' }} axisLine={false} tickLine={false} width={40} label={{ value:'AVG FINISH', angle:-90, position:'insideLeft', fill:C.t4, fontSize:9, fontFamily:'Space Mono' }} />
                      <Tooltip content={<ScatterTip />} wrapperStyle={{ outline:'none', border:'none' }} cursor={false} />
                      <ReferenceLine segment={[{ x:1, y:1 }, { x:20, y:20 }]} stroke="#f5c518" strokeWidth={1.5} strokeDasharray="4 4" strokeOpacity={0.5} />
                      {avgData.map(d => (
                        <Scatter key={d.driverCode} name={d.driverCode} data={[d]} fill={d.color} fillOpacity={0.9} r={8}>
                        </Scatter>
                      ))}
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              {/* Table */}
              <Panel>
                <SectionHeader label="DRIVER PERFORMANCE SUMMARY" sub={`${year} SEASON`} />
                <div style={{ overflowX:'auto' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', minWidth:700 }}>
                    <thead>
                      <tr style={{ borderBottom:`1px solid ${C.border}` }}>
                        {['#','DRIVER','TEAM','AVG GRID','AVG FINISH','AVG DELTA','RACES'].map(h => (
                          <th key={h} style={{ fontFamily:mono, fontSize:9, fontWeight:400, letterSpacing:'0.2em', color:C.t4, textAlign:'left', padding:'10px 20px' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {drivers.map((d, i) => {
                        const col = COLORS[i % COLORS.length]
                        const on = visible.has(d.driver_code)
                        const deltaColor = d.avg_delta > 0 ? '#00c27c' : d.avg_delta < 0 ? '#ff4444' : C.t3
                        return (
                          <tr key={d.driver_code} onClick={() => toggle(d.driver_code)}
                            style={{ borderBottom:'1px solid #0f0f0f', cursor:'pointer', background:on ? 'rgba(255,255,255,.018)' : 'transparent' }}
                            onMouseEnter={e => { if(!on) e.currentTarget.style.background='#111' }}
                            onMouseLeave={e => { if(!on) e.currentTarget.style.background=on ? 'rgba(255,255,255,.018)' : 'transparent' }}
                          >
                            <td style={{ padding:'11px 20px' }}>
                              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                                <span style={{ width:9, height:9, borderRadius:'50%', border:`1.5px solid ${col}`, background:on ? col : 'transparent', display:'inline-block' }} />
                                <span style={{ fontFamily:mono, fontSize:12, color:C.t4 }}>{i + 1}</span>
                              </div>
                            </td>
                            <td style={{ padding:'11px 20px' }}>
                              <span style={{ fontFamily:mono, fontSize:12, fontWeight:700, color:C.t1, letterSpacing:'0.06em' }}>{d.driver_code}</span>
                              <span style={{ fontFamily:ui, fontSize:13, color:C.t2, marginLeft:10 }}>{d.driver_name}</span>
                            </td>
                            <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:11, color:C.t4 }}>{d.constructor_name}</td>
                            <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:14, fontWeight:700, color:C.t2 }}>{d.avg_grid?.toFixed(1) ?? '—'}</td>
                            <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:14, fontWeight:700, color:C.t2 }}>{d.avg_finish?.toFixed(1) ?? '—'}</td>
                            <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:14, fontWeight:700, color:deltaColor }}>
                              {d.avg_delta != null ? (d.avg_delta > 0 ? `+${d.avg_delta.toFixed(1)}` : d.avg_delta.toFixed(1)) : '—'}
                            </td>
                            <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:12, color:C.t3 }}>{d.total_races}</td>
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
