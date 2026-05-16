import { useState } from 'react'
import StandingsTrend from './components/StandingsTrend'
import HeadToHead from './components/HeadToHead'
import RaceStrategy from './components/RaceStrategy'
import QualifyingVsRace from './components/QualifyingVsRace'
import ConstructorBattle from './components/ConstructorBattle'

export default function App() {
  const [page, setPage] = useState('standings')

  if (page === 'h2h') return <HeadToHead onNavigate={setPage} />
  if (page === 'strategy') return <RaceStrategy onNavigate={setPage} />
  if (page === 'qualifying') return <QualifyingVsRace onNavigate={setPage} />
  if (page === 'constructors') return <ConstructorBattle onNavigate={setPage} />
  return <StandingsTrend onNavigate={setPage} />
}