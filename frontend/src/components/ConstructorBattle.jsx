import { useState, useEffect, useCallback, useRef } from 'react'
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Cell } from 'recharts'
import { api } from '../api/client'

const mono="'Space Mono','Courier New',monospace", display="'Oswald','Arial Narrow',Arial,sans-serif", ui="'Inter','Segoe UI',Arial,sans-serif"
const C={bg:'#080808',panel:'#0a0a0a',border:'#1e1e1e',red:'#e8002d',t1:'#f0f0f0',t2:'#cccccc',t3:'#999999',t4:'#666666'}
const T1='#3b8beb', T2='#e8002d'
const NAV=[['STANDINGS','standings'],['HEAD-TO-HEAD','h2h'],['STRATEGY','strategy'],['QUALIFYING','qualifying'],['CONSTRUCTORS','constructors']]

function Panel({children,style={}}){return(<div style={{background:C.panel,border:`1px solid ${C.border}`,overflow:'hidden',...style}}><div style={{height:2,background:`linear-gradient(90deg,${C.red},transparent)`}}/>{children}</div>)}
function SectionHeader({label,sub}){return(<div style={{display:'flex',alignItems:'baseline',justifyContent:'space-between',padding:'18px 24px 14px',borderBottom:`1px solid ${C.border}`}}><span style={{fontFamily:display,fontSize:17,fontWeight:700,letterSpacing:'0.18em',color:C.t1}}>{label}</span>{sub&&<span style={{fontFamily:mono,fontSize:10,letterSpacing:'0.14em',color:C.t4}}>{sub}</span>}</div>)}
function Stat({label,v1,v2,c1,c2,better='higher',format=v=>v}){const b1=better==='lower'?v1<=v2:v1>=v2,b2=better==='lower'?v2<=v1:v2>=v1;return(<div style={{background:C.panel,border:`1px solid ${C.border}`,padding:'20px 24px'}}><div style={{fontFamily:mono,fontSize:9,letterSpacing:'0.22em',color:C.t4,marginBottom:14}}>{label}</div><div style={{display:'flex',alignItems:'flex-end',justifyContent:'space-between'}}><div><div style={{fontFamily:display,fontSize:32,fontWeight:700,color:b1?c1:C.t2,lineHeight:1}}>{format(v1)}</div>{b1&&<div style={{fontFamily:mono,fontSize:9,color:c1,letterSpacing:'0.15em',marginTop:4}}>▲ AHEAD</div>}</div><div style={{fontFamily:mono,fontSize:11,color:C.t4}}>VS</div><div style={{textAlign:'right'}}><div style={{fontFamily:display,fontSize:32,fontWeight:700,color:b2?c2:C.t2,lineHeight:1}}>{format(v2)}</div>{b2&&<div style={{fontFamily:mono,fontSize:9,color:c2,letterSpacing:'0.15em',marginTop:4}}>▲ AHEAD</div>}</div></div></div>)}

function TeamSelect({teams,value,onChange,disabled,color}){
  const [open,setOpen]=useState(false), ref=useRef()
  useEffect(()=>{const h=e=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false)};document.addEventListener('mousedown',h);return()=>document.removeEventListener('mousedown',h)},[])
  const sel=teams.find(t=>t.constructor_ref===value)
  return(<div ref={ref} style={{position:'relative',userSelect:'none',minWidth:220}}>
    <button onClick={()=>!disabled&&setOpen(o=>!o)} style={{width:'100%',display:'flex',alignItems:'center',gap:10,padding:'10px 14px',background:'#141414',border:`1px solid ${open?color:'#333'}`,cursor:'pointer'}}>
      <span style={{width:10,height:10,borderRadius:'50%',background:color,flexShrink:0}}/>
      <span style={{flex:1,textAlign:'left',fontFamily:mono,fontSize:12,fontWeight:700,color:C.t1,letterSpacing:'0.06em'}}>{sel?sel.name:'SELECT'}</span>
      <svg width="10" height="6" viewBox="0 0 10 6" fill="none" style={{transform:open?'rotate(180deg)':'none',transition:'transform 200ms'}}><path d="M1 1l4 4 4-4" stroke={C.t4} strokeWidth="1.5" strokeLinecap="round"/></svg>
    </button>
    {open&&<div style={{position:'fixed',top:0,left:0,right:0,bottom:0,zIndex:199}} onClick={()=>setOpen(false)}/>}
    {open&&(<div style={{position:'absolute',top:'calc(100% + 3px)',left:0,minWidth:260,zIndex:300,background:'#0f0f0f',border:'1px solid #444',boxShadow:'0 20px 60px rgba(0,0,0,.95)',maxHeight:340,overflowY:'auto'}}>
      {teams.map(t=>{const a=t.constructor_ref===value;return(<div key={t.constructor_ref} onClick={()=>{onChange(t.constructor_ref);setOpen(false)}} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 14px',cursor:'pointer',borderBottom:'1px solid #111',background:a?`${color}18`:'transparent'}} onMouseEnter={e=>{if(!a)e.currentTarget.style.background='#181818'}} onMouseLeave={e=>{if(!a)e.currentTarget.style.background=a?`${color}18`:'transparent'}}><span style={{fontFamily:ui,fontSize:13,color:a?C.t1:C.t2}}>{t.name}</span></div>)})}
    </div>)}
  </div>)
}

function ChartTip({active,payload,label,suffix=''}){if(!active||!payload?.length)return null;return(<div style={{background:'#111',border:'1px solid #333',padding:'10px 14px',fontFamily:mono,boxShadow:'0 8px 32px rgba(0,0,0,.8)'}}><div style={{fontSize:10,letterSpacing:'0.18em',color:C.t4,marginBottom:8}}>{label}</div>{payload.map(e=>(<div key={e.dataKey} style={{display:'flex',alignItems:'center',gap:8,marginBottom:4}}><span style={{width:7,height:7,borderRadius:'50%',background:e.color,flexShrink:0}}/><span style={{fontSize:12,color:C.t1,flex:1}}>{e.name}</span><span style={{fontSize:12,color:C.t2}}>{e.value!=null?`${Number(e.value).toFixed(0)}${suffix}`:'—'}</span></div>))}</div>)}

export default function ConstructorBattle({onNavigate=()=>{}}){
  const [seasons,setSeasons]=useState([])
  const [year,setYear]=useState(2024)
  const [teams,setTeams]=useState([])
  const [t1Ref,setT1Ref]=useState('')
  const [t2Ref,setT2Ref]=useState('')
  const [data,setData]=useState(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState(null)

  useEffect(()=>{api.getSeasons().then(d=>setSeasons((d.seasons??[]).filter(s=>s.year>=1980)))},[])
  useEffect(()=>{setTeams([]);setData(null);setT1Ref('');setT2Ref('');api.getConstructorsInSeason(year).then(d=>{const t=d.constructors??[];setTeams(t)}).catch(()=>setTeams([]))},[year])

  const fetchBattle=useCallback(async()=>{
    if(!t1Ref||!t2Ref||t1Ref===t2Ref)return
    setLoading(true);setError(null);setData(null)
    try{setData(await api.getConstructorBattle(year,t1Ref,t2Ref))}catch(e){setError(e.message)}finally{setLoading(false)}
  },[year,t1Ref,t2Ref])

  const races=data?.races??[], s=data?.summary, tm1=data?.team1, tm2=data?.team2
  const yearsList=seasons.map(s=>s.year)
  const labels=races.map(r=>r.race_name.replace(' Grand Prix','').replace('Emilia Romagna','Imola').replace('São Paulo','Brazil'))
  const cumData=races.map((r,i)=>({name:labels[i],[tm1?.name??'T1']:r.t1_cumulative,[tm2?.name??'T2']:r.t2_cumulative}))
  const gapData=races.map((r,i)=>({name:labels[i],gap:r.t1_cumulative-r.t2_cumulative}))
  const perRaceData=races.map((r,i)=>({name:labels[i],[tm1?.name??'T1']:r.t1_points,[tm2?.name??'T2']:r.t2_points}))

  return(<>
    <style>{`@import url('https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Space+Mono:wght@400;700&family=Inter:wght@300;400;500;600&display=swap');*{box-sizing:border-box;margin:0;padding:0}body{background:#080808}::-webkit-scrollbar{width:4px}::-webkit-scrollbar-track{background:#080808}::-webkit-scrollbar-thumb{background:#333}button{outline:none}@keyframes spin{to{transform:rotate(360deg)}}`}</style>

    <div style={{minHeight:'100vh',background:C.bg,backgroundImage:'repeating-linear-gradient(45deg,transparent,transparent 1px,rgba(255,255,255,.01) 1px,rgba(255,255,255,.01) 2px)',color:C.t1,fontFamily:ui}}>

      <header style={{position:'sticky',top:0,zIndex:100,background:'rgba(8,8,8,.97)',backdropFilter:'blur(16px)',borderBottom:`1px solid ${C.border}`}}>
        <div style={{maxWidth:1500,margin:'0 auto',padding:'0 36px',height:60,display:'flex',alignItems:'center',justifyContent:'space-between'}}>
          <div style={{display:'flex',alignItems:'center',gap:16}}>
            <span style={{fontFamily:display,fontSize:34,fontWeight:700,color:C.red,letterSpacing:-1,lineHeight:1}}>F1</span>
            <div style={{width:1,height:28,background:'#222'}}/>
            <div style={{display:'flex',flexDirection:'column',gap:3}}><span style={{fontFamily:display,fontSize:17,fontWeight:600,letterSpacing:'0.22em',color:C.t1,lineHeight:1}}>ANALYTICS</span><span style={{fontFamily:mono,fontSize:9,letterSpacing:'0.12em',color:C.t4,lineHeight:1}}>PERFORMANCE INTELLIGENCE PLATFORM</span></div>
          </div>
          <nav style={{display:'flex',gap:2}}>
            {NAV.map(([label,target])=>{const active=target==='constructors';return <span key={label} onClick={()=>!active&&onNavigate(target)} style={{fontFamily:mono,fontSize:11,letterSpacing:'0.14em',padding:'8px 16px',border:'1px solid',borderColor:active?C.red:'transparent',background:active?'rgba(232,0,45,.1)':'transparent',color:active?C.t1:C.t4,cursor:active?'default':'pointer'}}>{label}</span>})}
          </nav>
          <div style={{display:'flex',alignItems:'center',gap:8}}><span style={{width:7,height:7,borderRadius:'50%',background:'#00c27c',boxShadow:'0 0 8px #00c27c',display:'inline-block'}}/><span style={{fontFamily:mono,fontSize:10,letterSpacing:'0.14em',color:C.t3}}>LIVE DATA</span></div>
        </div>
        <div style={{height:2,background:'linear-gradient(90deg,#e8002d 0%,#5a000f 55%,transparent 100%)'}}/>
      </header>

      <main style={{maxWidth:1500,margin:'0 auto',padding:'40px 36px 80px'}}>
        <div style={{paddingBottom:32,borderBottom:'1px solid #1a1a1a',marginBottom:32}}>
          <span style={{fontFamily:mono,fontSize:11,letterSpacing:'0.32em',color:C.red,display:'block',marginBottom:6}}>TEAM</span>
          <span style={{fontFamily:display,fontSize:48,fontWeight:700,letterSpacing:'0.05em',color:'#ffffff',lineHeight:1}}>CONSTRUCTOR BATTLE</span>
        </div>

        <div style={{display:'flex',alignItems:'center',gap:16,marginBottom:32,flexWrap:'wrap'}}>
          <div style={{display:'flex',alignItems:'center',gap:10}}><span style={{fontFamily:mono,fontSize:10,letterSpacing:'0.2em',color:C.t3}}>SEASON</span>
            <select value={year} onChange={e=>setYear(Number(e.target.value))} disabled={loading} style={{appearance:'none',background:'#141414',border:'1px solid #333',color:C.t1,fontFamily:mono,fontSize:12,padding:'10px 36px 10px 14px',cursor:'pointer',backgroundImage:"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23666' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\")",backgroundRepeat:'no-repeat',backgroundPosition:'right 10px center'}}>{yearsList.map(y=><option key={y} value={y}>{y}</option>)}</select>
          </div>
          <div style={{width:1,height:36,background:'#222'}}/>
          <div style={{display:'flex',alignItems:'center',gap:10}}><span style={{fontFamily:mono,fontSize:10,letterSpacing:'0.2em',color:T1}}>TEAM 1</span><TeamSelect teams={teams} value={t1Ref} onChange={setT1Ref} disabled={loading} color={T1}/></div>
          <span style={{fontFamily:display,fontSize:22,fontWeight:700,color:C.t4}}>VS</span>
          <div style={{display:'flex',alignItems:'center',gap:10}}><span style={{fontFamily:mono,fontSize:10,letterSpacing:'0.2em',color:T2}}>TEAM 2</span><TeamSelect teams={teams} value={t2Ref} onChange={setT2Ref} disabled={loading} color={T2}/></div>
          <div style={{width:1,height:36,background:'#222'}}/>
          <button onClick={fetchBattle} disabled={loading||!t1Ref||!t2Ref||t1Ref===t2Ref} style={{padding:'10px 28px',background:loading?'#1a1a1a':C.red,border:'none',color:'#fff',fontFamily:mono,fontSize:12,fontWeight:700,letterSpacing:'0.15em',cursor:loading?'default':'pointer',opacity:(!t1Ref||!t2Ref||t1Ref===t2Ref)?0.4:1}}>{loading?'LOADING...':'COMPARE →'}</button>
        </div>

        {loading&&(<div style={{display:'flex',alignItems:'center',gap:12,padding:'40px 0',fontFamily:mono,fontSize:12,letterSpacing:'0.16em',color:C.t3}}><div style={{width:16,height:16,border:'2px solid #252525',borderTopColor:C.red,borderRadius:'50%',animation:'spin 0.7s linear infinite'}}/>FETCHING CONSTRUCTOR DATA...</div>)}
        {error&&!loading&&(<div style={{display:'flex',alignItems:'center',gap:14,padding:'14px 20px',background:'rgba(232,0,45,.06)',border:'1px solid rgba(232,0,45,.25)',fontFamily:mono,fontSize:13,color:C.t2}}><span style={{color:C.red,fontWeight:700,fontSize:11}}>ERR</span>{error}</div>)}

        {data&&!loading&&(<>
          {/* Team banner */}
          <div style={{display:'grid',gridTemplateColumns:'1fr auto 1fr',gap:0,marginBottom:24,border:`1px solid ${C.border}`}}>
            <div style={{background:`${T1}12`,borderRight:`1px solid ${C.border}`,padding:'24px 28px'}}><div style={{fontFamily:mono,fontSize:11,color:T1,letterSpacing:'0.2em',marginBottom:6}}>TEAM 1</div><div style={{fontFamily:display,fontSize:32,fontWeight:700,color:C.t1,letterSpacing:'0.06em'}}>{tm1.name}</div></div>
            <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:'0 32px',background:C.panel}}><div style={{fontFamily:display,fontSize:13,fontWeight:700,color:C.t4,letterSpacing:'0.2em'}}>{year}</div><div style={{fontFamily:display,fontSize:28,fontWeight:700,color:C.t3,margin:'4px 0'}}>VS</div><div style={{fontFamily:mono,fontSize:10,color:C.t4,letterSpacing:'0.15em'}}>{s.races_completed} RACES</div></div>
            <div style={{background:`${T2}12`,borderLeft:`1px solid ${C.border}`,padding:'24px 28px',textAlign:'right'}}><div style={{fontFamily:mono,fontSize:11,color:T2,letterSpacing:'0.2em',marginBottom:6}}>TEAM 2</div><div style={{fontFamily:display,fontSize:32,fontWeight:700,color:C.t1,letterSpacing:'0.06em'}}>{tm2.name}</div></div>
          </div>

          {/* Stat cards */}
          <div style={{display:'grid',gridTemplateColumns:'repeat(4, 1fr)',gap:1,marginBottom:24,background:C.border}}>
            <Stat label="TOTAL POINTS" v1={s.t1_points_total} v2={s.t2_points_total} c1={T1} c2={T2} better="higher" format={v=>v.toFixed(0)}/>
            <Stat label="RACE WINS" v1={s.t1_wins} v2={s.t2_wins} c1={T1} c2={T2} better="higher"/>
            <Stat label="PODIUMS" v1={s.t1_podiums} v2={s.t2_podiums} c1={T1} c2={T2} better="higher"/>
            <Stat label="POINTS GAP" v1={s.points_gap.toFixed(0)} v2="pts" c1={T1} c2={T2} better="higher"/>
          </div>

          {/* Cumulative chart */}
          <Panel style={{marginBottom:24}}><SectionHeader label="CUMULATIVE POINTS" sub="CHAMPIONSHIP TRAJECTORY"/>
            <div style={{padding:'24px 8px 12px'}}><ResponsiveContainer width="100%" height={340}>
              <LineChart data={cumData} margin={{top:8,right:24,left:0,bottom:0}}>
                <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false}/>
                <XAxis dataKey="name" tick={{fill:C.t3,fontSize:10,fontFamily:'Space Mono'}} axisLine={{stroke:'#222'}} tickLine={false} angle={-40} textAnchor="end" height={80} interval={0}/>
                <YAxis tick={{fill:C.t3,fontSize:11,fontFamily:'Space Mono'}} axisLine={false} tickLine={false} width={50}/>
                <Tooltip content={<ChartTip suffix=" pts"/>} wrapperStyle={{outline:'none',border:'none'}} cursor={{stroke:'rgba(255,255,255,.07)',strokeWidth:1}}/>
                <Line type="monotone" dataKey={tm1.name} stroke={T1} strokeWidth={2.5} dot={false} activeDot={{r:5,strokeWidth:0}}/>
                <Line type="monotone" dataKey={tm2.name} stroke={T2} strokeWidth={2.5} dot={false} activeDot={{r:5,strokeWidth:0}}/>
              </LineChart>
            </ResponsiveContainer></div>
          </Panel>

          {/* Gap chart */}
          <Panel style={{marginBottom:24}}><SectionHeader label="POINTS GAP" sub={`POSITIVE = ${tm1.name.toUpperCase()} LEADS`}/>
            <div style={{padding:'24px 8px 12px'}}><ResponsiveContainer width="100%" height={240}>
              <BarChart data={gapData} margin={{top:8,right:24,left:0,bottom:0}}>
                <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false}/>
                <XAxis dataKey="name" tick={{fill:C.t3,fontSize:10,fontFamily:'Space Mono'}} axisLine={{stroke:'#222'}} tickLine={false} angle={-40} textAnchor="end" height={80} interval={0}/>
                <YAxis tick={{fill:C.t3,fontSize:11,fontFamily:'Space Mono'}} axisLine={false} tickLine={false} width={50}/>
                <ReferenceLine y={0} stroke="#333" strokeWidth={1}/>
                <Tooltip wrapperStyle={{outline:'none',border:'none'}} cursor={{fill:'rgba(255,255,255,.03)'}} content={({active,payload,label})=>{if(!active||!payload?.length)return null;const v=payload[0].value;return(<div style={{background:'#111',border:'1px solid #333',padding:'10px 14px',fontFamily:mono}}><div style={{fontSize:10,color:C.t4,marginBottom:6}}>{label}</div><div style={{fontSize:13,color:v>0?T1:T2,fontWeight:700}}>{v>0?tm1.name:tm2.name} +{Math.abs(v).toFixed(0)} pts</div></div>)}}/>
                <Bar dataKey="gap" radius={0}>{gapData.map((e,i)=>(<Cell key={i} fill={e.gap>=0?T1:T2} fillOpacity={0.85}/>))}</Bar>
              </BarChart>
            </ResponsiveContainer></div>
          </Panel>

          {/* Per-race points */}
          <Panel style={{marginBottom:24}}><SectionHeader label="POINTS PER RACE" sub="SIDE BY SIDE"/>
            <div style={{padding:'24px 8px 12px'}}><ResponsiveContainer width="100%" height={260}>
              <BarChart data={perRaceData} margin={{top:8,right:24,left:0,bottom:0}} barGap={2}>
                <CartesianGrid strokeDasharray="2 6" stroke="rgba(255,255,255,.04)" vertical={false}/>
                <XAxis dataKey="name" tick={{fill:C.t3,fontSize:10,fontFamily:'Space Mono'}} axisLine={{stroke:'#222'}} tickLine={false} angle={-40} textAnchor="end" height={80} interval={0}/>
                <YAxis tick={{fill:C.t3,fontSize:11,fontFamily:'Space Mono'}} axisLine={false} tickLine={false} width={40}/>
                <Tooltip content={<ChartTip suffix=" pts"/>} wrapperStyle={{outline:'none',border:'none'}} cursor={{fill:'rgba(255,255,255,.03)'}}/>
                <Bar dataKey={tm1.name} fill={T1} fillOpacity={0.8} name={tm1.name}/>
                <Bar dataKey={tm2.name} fill={T2} fillOpacity={0.8} name={tm2.name}/>
              </BarChart>
            </ResponsiveContainer></div>
          </Panel>

          {/* Race table */}
          <Panel><SectionHeader label="RACE BY RACE" sub={`${tm1.name} VS ${tm2.name}`}/>
            <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',minWidth:800}}>
              <thead><tr style={{borderBottom:`1px solid ${C.border}`}}>
                {['RND','RACE',`${tm1.name}`,`${tm2.name}`,'GAP','LEADER'].map(h=>(<th key={h} style={{fontFamily:mono,fontSize:9,fontWeight:400,letterSpacing:'0.2em',color:C.t4,textAlign:'left',padding:'10px 16px'}}>{h}</th>))}
              </tr></thead>
              <tbody>{races.map((r,i)=>{
                const gap=(r.t1_cumulative-r.t2_cumulative).toFixed(0)
                const leader=r.t1_cumulative>r.t2_cumulative?tm1.name:r.t2_cumulative>r.t1_cumulative?tm2.name:'='
                const lColor=leader===tm1.name?T1:leader===tm2.name?T2:C.t4
                return(<tr key={i} style={{borderBottom:'1px solid #0f0f0f'}} onMouseEnter={e=>e.currentTarget.style.background='#111'} onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                  <td style={{padding:'11px 16px',fontFamily:mono,fontSize:11,color:C.t4}}>{r.round}</td>
                  <td style={{padding:'11px 16px',fontFamily:ui,fontSize:13,color:C.t2}}>{r.race_name.replace(' Grand Prix','')}</td>
                  <td style={{padding:'11px 16px',fontFamily:mono,fontSize:12,color:T1}}>{r.t1_points.toFixed(0)} <span style={{color:C.t4,fontSize:10}}>({r.t1_drivers.map(d=>`${d.driver_code||'?'} P${d.position||'—'}`).join(', ')})</span></td>
                  <td style={{padding:'11px 16px',fontFamily:mono,fontSize:12,color:T2}}>{r.t2_points.toFixed(0)} <span style={{color:C.t4,fontSize:10}}>({r.t2_drivers.map(d=>`${d.driver_code||'?'} P${d.position||'—'}`).join(', ')})</span></td>
                  <td style={{padding:'11px 16px',fontFamily:mono,fontSize:12,color:Number(gap)>0?T1:Number(gap)<0?T2:C.t4}}>{Number(gap)>0?`+${gap}`:gap}</td>
                  <td style={{padding:'11px 16px',fontFamily:mono,fontSize:12,fontWeight:700,color:lColor}}>{leader}</td>
                </tr>)
              })}</tbody>
            </table></div>
          </Panel>
        </>)}
      </main>
    </div>
  </>)
}
