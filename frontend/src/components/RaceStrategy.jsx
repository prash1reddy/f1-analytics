import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../api/client'

const mono = "'Space Mono','Courier New',monospace"
const display = "'Oswald','Arial Narrow',Arial,sans-serif"
const ui = "'Inter','Segoe UI',Arial,sans-serif"
const C = { bg:'#080808', panel:'#0a0a0a', border:'#1e1e1e', red:'#e8002d', t1:'#f0f0f0', t2:'#cccccc', t3:'#999999', t4:'#666666' }
const STINT_COLORS = ['#3b8beb','#f5c518','#e8002d','#00c27c','#b44fff','#ff6b2b','#00cdd6','#ff3fa4']

function Panel({ children, style = {} }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, overflow: 'hidden', ...style }}>
      <div style={{ height: 2, background: `linear-gradient(90deg,${C.red},transparent)` }} />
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

/* ── Race selector dropdown ──────────────────────────── */
function RaceSelect({ races, value, onChange, disabled }) {
  const [open, setOpen] = useState(false)
  const ref = useRef()
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [])
  const selected = races.find(r => r.race_id === value)
  return (
    <div ref={ref} style={{ position:'relative', userSelect:'none', minWidth:280 }}>
      <button onClick={() => !disabled && setOpen(o => !o)} style={{
        width:'100%', display:'flex', alignItems:'center', gap:10, padding:'10px 14px',
        background:'#141414', border:`1px solid ${open ? C.red : '#333'}`, cursor:'pointer', transition:'border-color 120ms',
      }}>
        <span style={{ flex:1, textAlign:'left', fontFamily:mono, fontSize:12, fontWeight:700, color:C.t1, letterSpacing:'0.06em' }}>
          {selected ? `R${selected.round}` : 'SELECT'}
        </span>
        <span style={{ fontFamily:ui, fontSize:12, color:C.t3, flex:3, textAlign:'left' }}>
          {selected ? selected.name : '—'}
        </span>
        <svg width="10" height="6" viewBox="0 0 10 6" fill="none" style={{ transform:open?'rotate(180deg)':'none', transition:'transform 200ms', flexShrink:0 }}>
          <path d="M1 1l4 4 4-4" stroke={C.t4} strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </button>
      {open && <div style={{ position:'fixed', top:0, left:0, right:0, bottom:0, zIndex:199 }} onClick={() => setOpen(false)} />}
      {open && (
        <div style={{ position:'absolute', top:'calc(100% + 3px)', left:0, minWidth:360, zIndex:300, background:'#0f0f0f', border:'1px solid #444', boxShadow:'0 20px 60px rgba(0,0,0,.95)', maxHeight:380, overflowY:'auto' }}>
          {races.map(r => {
            const active = r.race_id === value
            return (
              <div key={r.race_id} onClick={() => { onChange(r.race_id); setOpen(false) }}
                style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', cursor:'pointer', borderBottom:'1px solid #111', background:active?`${C.red}18`:'transparent', transition:'background 80ms' }}
                onMouseEnter={e => { if(!active) e.currentTarget.style.background='#181818' }}
                onMouseLeave={e => { if(!active) e.currentTarget.style.background=active?`${C.red}18`:'transparent' }}
              >
                <span style={{ fontFamily:mono, fontSize:11, fontWeight:700, color:active?C.red:C.t4, minWidth:28 }}>R{r.round}</span>
                <span style={{ fontFamily:ui, fontSize:13, color:active?C.t1:C.t2, flex:1 }}>{r.name}</span>
                <span style={{ fontFamily:mono, fontSize:10, color:C.t4 }}>{r.country}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ── SVG Stint Timeline ──────────────────────────────── */
function StintTimeline({ strategies, totalLaps }) {
  const LEFT = 120, RIGHT = 40, ROW = 34, TOP = 36, BAR_H = 20
  const count = strategies.length
  const W = 900, H = TOP + count * ROW + 20
  const barW = W - LEFT - RIGHT
  const lapScale = l => LEFT + ((l - 1) / Math.max(totalLaps - 1, 1)) * barW
  const [tip, setTip] = useState(null)

  // Tick marks every ~10 laps
  const tickInterval = totalLaps <= 30 ? 5 : totalLaps <= 60 ? 10 : 15
  const ticks = []
  for (let l = 1; l <= totalLaps; l += tickInterval) ticks.push(l)
  if (ticks[ticks.length - 1] !== totalLaps) ticks.push(totalLaps)

  return (
    <div style={{ position:'relative', overflowX:'auto', padding:'20px 24px' }}>
      <svg width={W} height={H} style={{ display:'block' }}>
        {/* Grid lines */}
        {ticks.map(l => (
          <g key={l}>
            <line x1={lapScale(l)} y1={TOP - 4} x2={lapScale(l)} y2={H - 10} stroke="rgba(255,255,255,.06)" strokeWidth={1} />
            <text x={lapScale(l)} y={TOP - 10} fill={C.t4} fontSize={9} fontFamily="Space Mono" textAnchor="middle">L{l}</text>
          </g>
        ))}

        {/* Driver rows */}
        {strategies.map((drv, i) => {
          const y = TOP + i * ROW
          const posLabel = drv.finish_position ? `P${drv.finish_position}` : 'DNF'
          const posColor = !drv.finish_position ? '#ff4444' : drv.finish_position <= 3 ? C.red : C.t3
          return (
            <g key={i}>
              {/* Driver label */}
              <text x={4} y={y + BAR_H / 2 + 4} fill={C.t2} fontSize={11} fontFamily="Space Mono" fontWeight={700}>{drv.driver_code || '???'}</text>
              <text x={44} y={y + BAR_H / 2 + 4} fill={posColor} fontSize={9} fontFamily="Space Mono">{posLabel}</text>

              {/* Stint bars */}
              {drv.stints.map((st, si) => {
                const x1 = lapScale(st.start_lap)
                const x2 = lapScale(st.end_lap)
                const w = Math.max(x2 - x1, 3)
                const col = STINT_COLORS[si % STINT_COLORS.length]
                return (
                  <g key={si}>
                    <rect x={x1} y={y} width={w} height={BAR_H} rx={2} fill={col} fillOpacity={0.8}
                      style={{ cursor:'pointer', transition:'fill-opacity 100ms' }}
                      onMouseEnter={e => {
                        e.currentTarget.setAttribute('fill-opacity', '1')
                        const box = e.currentTarget.getBoundingClientRect()
                        setTip({ x: box.left + box.width / 2, y: box.top - 8, stint: st, driver: drv, color: col })
                      }}
                      onMouseLeave={e => { e.currentTarget.setAttribute('fill-opacity', '0.8'); setTip(null) }}
                    />
                    {w > 28 && (
                      <text x={x1 + w / 2} y={y + BAR_H / 2 + 4} fill="#fff" fontSize={9} fontFamily="Space Mono" fontWeight={700} textAnchor="middle" pointerEvents="none">
                        {st.laps}L
                      </text>
                    )}
                    {/* Pit stop marker between stints */}
                    {st.pit_stop_duration && (
                      <g>
                        <line x1={x1} y1={y - 2} x2={x1} y2={y + BAR_H + 2} stroke="#fff" strokeWidth={1.5} strokeOpacity={0.5} />
                      </g>
                    )}
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>

      {/* Floating tooltip */}
      {tip && (
        <div style={{
          position:'fixed', left:tip.x, top:tip.y, transform:'translate(-50%, -100%)', zIndex:500,
          background:'#111', border:'1px solid #333', padding:'10px 14px', fontFamily:mono, boxShadow:'0 8px 32px rgba(0,0,0,.8)', pointerEvents:'none', whiteSpace:'nowrap',
        }}>
          <div style={{ fontSize:10, letterSpacing:'0.18em', color:C.t4, marginBottom:6 }}>{tip.driver.driver_code} — STINT {tip.stint.stint_number}</div>
          <div style={{ display:'flex', gap:16 }}>
            <div>
              <span style={{ fontSize:9, color:C.t4 }}>LAPS </span>
              <span style={{ fontSize:13, color:C.t1, fontWeight:700 }}>{tip.stint.start_lap}–{tip.stint.end_lap}</span>
              <span style={{ fontSize:11, color:C.t3, marginLeft:6 }}>({tip.stint.laps}L)</span>
            </div>
            {tip.stint.pit_stop_duration && (
              <div>
                <span style={{ fontSize:9, color:C.t4 }}>PIT </span>
                <span style={{ fontSize:13, color:'#f5c518', fontWeight:700 }}>{Number(tip.stint.pit_stop_duration).toFixed(1)}s</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/* ── Main component ──────────────────────────────────── */
export default function RaceStrategy({ onNavigate = () => {} }) {
  const [seasons, setSeasons] = useState([])
  const [year, setYear] = useState(2024)
  const [races, setRaces] = useState([])
  const [raceId, setRaceId] = useState(null)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.getSeasons().then(d => setSeasons((d.seasons ?? []).filter(s => s.year >= 1980)))
  }, [])

  useEffect(() => {
    setRaces([]); setRaceId(null); setData(null); setError(null)
    api.getRaces(year, { status: 'completed' })
      .then(d => { const r = d.races ?? []; setRaces(r); if (r.length) setRaceId(r[r.length - 1].race_id) })
      .catch(() => setRaces([]))
  }, [year])

  const fetchStrategy = useCallback(async () => {
    if (!raceId) return
    setLoading(true); setError(null); setData(null)
    try {
      setData(await api.getRaceStrategy(raceId))
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [raceId])

  const yearsList = seasons.map(s => s.year)

  // Summary stats
  const strats = data?.strategies ?? []
  const withStops = strats.filter(s => s.total_stops > 0)
  const stopCounts = {}
  withStops.forEach(s => { stopCounts[s.total_stops] = (stopCounts[s.total_stops] || 0) + 1 })
  const firstStopLaps = withStops.map(s => s.stints[0]?.end_lap).filter(Boolean)
  const avgFirstStop = firstStopLaps.length ? (firstStopLaps.reduce((a, b) => a + b, 0) / firstStopLaps.length).toFixed(1) : '—'
  const earliestStop = firstStopLaps.length ? Math.min(...firstStopLaps) : '—'
  const latestFirstStop = firstStopLaps.length ? Math.max(...firstStopLaps) : '—'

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
              {[['STANDINGS','standings',false],['HEAD-TO-HEAD','h2h',false],['STRATEGY','strategy',true],['QUALIFYING','qualifying',false],['CONSTRUCTORS','constructors',false]].map(([label,target,active]) => (
                <span key={label} onClick={() => !active && onNavigate(target)} style={{ fontFamily:mono, fontSize:11, letterSpacing:'0.14em', padding:'8px 20px', border:'1px solid', borderColor:active?C.red:'transparent', background:active?'rgba(232,0,45,.1)':'transparent', color:active?C.t1:C.t4, cursor:active?'default':'pointer' }}>
                  {label}
                </span>
              ))}
            </nav>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <span style={{ width:7, height:7, borderRadius:'50%', background:'#00c27c', boxShadow:'0 0 8px #00c27c', display:'inline-block' }} />
              <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.14em', color:C.t3 }}>LIVE DATA</span>
            </div>
          </div>
          <div style={{ height:2, background:'linear-gradient(90deg,#e8002d 0%,#5a000f 55%,transparent 100%)' }} />
        </header>

        <main style={{ maxWidth:1500, margin:'0 auto', padding:'40px 36px 80px' }}>

          {/* Title */}
          <div style={{ paddingBottom:32, borderBottom:'1px solid #1a1a1a', marginBottom:32 }}>
            <span style={{ fontFamily:mono, fontSize:11, letterSpacing:'0.32em', color:C.red, display:'block', marginBottom:6 }}>RACE</span>
            <span style={{ fontFamily:display, fontSize:48, fontWeight:700, letterSpacing:'0.05em', color:'#ffffff', lineHeight:1 }}>STRATEGY TIMELINE</span>
          </div>

          {/* Controls */}
          <div style={{ display:'flex', alignItems:'center', gap:16, marginBottom:32, flexWrap:'wrap' }}>
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.2em', color:C.t3 }}>SEASON</span>
              <select value={year} onChange={e => setYear(Number(e.target.value))} disabled={loading}
                style={{ appearance:'none', background:'#141414', border:'1px solid #333', color:C.t1, fontFamily:mono, fontSize:12, padding:'10px 36px 10px 14px', cursor:'pointer', backgroundImage:"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23666' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\")", backgroundRepeat:'no-repeat', backgroundPosition:'right 10px center' }}>
                {yearsList.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>

            <div style={{ width:1, height:36, background:'#222' }} />

            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.2em', color:C.t3 }}>RACE</span>
              <RaceSelect races={races} value={raceId} onChange={setRaceId} disabled={loading} />
            </div>

            <div style={{ width:1, height:36, background:'#222' }} />

            <button onClick={fetchStrategy} disabled={loading || !raceId}
              style={{ padding:'10px 28px', background:loading?'#1a1a1a':C.red, border:'none', color:'#fff', fontFamily:mono, fontSize:12, fontWeight:700, letterSpacing:'0.15em', cursor:loading?'default':'pointer', transition:'background 150ms', opacity:!raceId?0.4:1 }}>
              {loading ? 'LOADING...' : 'ANALYZE →'}
            </button>
          </div>

          {/* Loading */}
          {loading && (
            <div style={{ display:'flex', alignItems:'center', gap:12, padding:'40px 0', fontFamily:mono, fontSize:12, letterSpacing:'0.16em', color:C.t3 }}>
              <div style={{ width:16, height:16, border:'2px solid #252525', borderTopColor:C.red, borderRadius:'50%', animation:'spin 0.7s linear infinite' }} />
              FETCHING STRATEGY DATA...
            </div>
          )}

          {/* Error */}
          {error && !loading && (
            <div style={{ display:'flex', alignItems:'center', gap:14, padding:'14px 20px', background:'rgba(232,0,45,.06)', border:'1px solid rgba(232,0,45,.25)', fontFamily:mono, fontSize:13, color:C.t2 }}>
              <span style={{ color:C.red, fontWeight:700, fontSize:11 }}>ERR</span>{error}
            </div>
          )}

          {/* Results */}
          {data && !loading && (
            <>
              {/* Race info banner */}
              <div style={{ display:'flex', alignItems:'center', gap:24, padding:'20px 28px', background:C.panel, border:`1px solid ${C.border}`, marginBottom:24 }}>
                <div>
                  <div style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.2em', color:C.red, marginBottom:4 }}>ROUND {data.round}</div>
                  <div style={{ fontFamily:display, fontSize:28, fontWeight:700, letterSpacing:'0.06em', color:C.t1 }}>{data.race_name}</div>
                  <div style={{ fontFamily:ui, fontSize:14, color:C.t3, marginTop:2 }}>{data.circuit} — {data.date}</div>
                </div>
                <div style={{ marginLeft:'auto', textAlign:'right' }}>
                  <div style={{ fontFamily:display, fontSize:36, fontWeight:700, color:C.t1 }}>{data.total_laps}</div>
                  <div style={{ fontFamily:mono, fontSize:9, letterSpacing:'0.2em', color:C.t4 }}>LAPS</div>
                </div>
                <div style={{ textAlign:'right' }}>
                  <div style={{ fontFamily:display, fontSize:36, fontWeight:700, color:C.t1 }}>{data.total_drivers}</div>
                  <div style={{ fontFamily:mono, fontSize:9, letterSpacing:'0.2em', color:C.t4 }}>DRIVERS</div>
                </div>
              </div>

              {/* Summary stat cards */}
              <div style={{ display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:1, marginBottom:24, background:C.border }}>
                {[
                  ['STRATEGY SPLIT', Object.entries(stopCounts).sort((a,b) => b[1]-a[1]).map(([k,v]) => `${k}-stop: ${v}`).join(' · ') || 'No data'],
                  ['AVG FIRST STOP', `Lap ${avgFirstStop}`],
                  ['EARLIEST STOP', `Lap ${earliestStop}`],
                  ['LATEST FIRST STOP', `Lap ${latestFirstStop}`],
                ].map(([label, value]) => (
                  <div key={label} style={{ background:C.panel, padding:'20px 24px' }}>
                    <div style={{ fontFamily:mono, fontSize:9, letterSpacing:'0.22em', color:C.t4, marginBottom:12 }}>{label}</div>
                    <div style={{ fontFamily:display, fontSize:20, fontWeight:700, color:C.t1 }}>{value}</div>
                  </div>
                ))}
              </div>

              {/* Stint legend */}
              <div style={{ display:'flex', alignItems:'center', gap:16, padding:'12px 20px', background:C.panel, border:`1px solid ${C.border}`, marginBottom:4 }}>
                <span style={{ fontFamily:mono, fontSize:10, letterSpacing:'0.2em', color:C.t3 }}>STINTS</span>
                {STINT_COLORS.slice(0, 5).map((col, i) => (
                  <div key={i} style={{ display:'flex', alignItems:'center', gap:6 }}>
                    <span style={{ width:12, height:12, borderRadius:2, background:col, display:'inline-block' }} />
                    <span style={{ fontFamily:mono, fontSize:10, color:C.t3 }}>STINT {i + 1}</span>
                  </div>
                ))}
                <span style={{ fontFamily:mono, fontSize:9, color:C.t4, marginLeft:'auto' }}>HOVER FOR DETAILS</span>
              </div>

              {/* SVG Timeline */}
              <Panel style={{ marginBottom:24 }}>
                <SectionHeader label="PIT STOP TIMELINE" sub={`${data.total_drivers} DRIVERS · ${data.total_laps} LAPS`} />
                <StintTimeline strategies={strats} totalLaps={data.total_laps} />
              </Panel>

              {/* Pit stop table */}
              <Panel>
                <SectionHeader label="PIT STOP DETAILS" sub="ALL STOPS" />
                <div style={{ overflowX:'auto' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', minWidth:700 }}>
                    <thead>
                      <tr style={{ borderBottom:`1px solid ${C.border}` }}>
                        {['POS','DRIVER','TEAM','STOPS','STOP LAPS','STATUS'].map(h => (
                          <th key={h} style={{ fontFamily:mono, fontSize:9, fontWeight:400, letterSpacing:'0.2em', color:C.t4, textAlign:'left', padding:'10px 20px' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {strats.map((drv, i) => (
                        <tr key={i} style={{ borderBottom:'1px solid #0f0f0f' }}
                          onMouseEnter={e => e.currentTarget.style.background='#111'}
                          onMouseLeave={e => e.currentTarget.style.background='transparent'}
                        >
                          <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:13, color: !drv.finish_position?'#ff4444':drv.finish_position<=3?C.red:C.t3, fontWeight:700 }}>
                            {drv.finish_position ? `P${drv.finish_position}` : 'DNF'}
                          </td>
                          <td style={{ padding:'11px 20px' }}>
                            <span style={{ fontFamily:mono, fontSize:12, fontWeight:700, color:C.t1, letterSpacing:'0.06em' }}>{drv.driver_code}</span>
                            <span style={{ fontFamily:ui, fontSize:13, color:C.t2, marginLeft:10 }}>{drv.driver_name}</span>
                          </td>
                          <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:11, color:C.t4 }}>{drv.constructor_name}</td>
                          <td style={{ padding:'11px 20px', fontFamily:display, fontSize:18, fontWeight:700, color:C.t1 }}>{drv.total_stops}</td>
                          <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:11, color:C.t3 }}>
                            {drv.stints.filter(s => s.pit_stop_duration).map((s, j) => (
                              <span key={j} style={{ display:'inline-flex', alignItems:'center', gap:4, marginRight:12, padding:'2px 8px', background:`${STINT_COLORS[s.stint_number - 1]}22`, border:`1px solid ${STINT_COLORS[s.stint_number - 1]}44` }}>
                                <span style={{ color:C.t2 }}>L{s.end_lap}</span>
                                <span style={{ color:'#f5c518', fontWeight:700 }}>{Number(s.pit_stop_duration).toFixed(1)}s</span>
                              </span>
                            ))}
                            {drv.total_stops === 0 && <span style={{ color:C.t4 }}>—</span>}
                          </td>
                          <td style={{ padding:'11px 20px', fontFamily:mono, fontSize:11, color: drv.finish_status === 'Finished' || drv.finish_status?.startsWith('+') ? '#00c27c' : '#ff4444' }}>
                            {drv.finish_status || '—'}
                          </td>
                        </tr>
                      ))}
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
