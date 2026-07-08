import { useEffect, useState, type ComponentType, type JSX } from 'react'
import { ensureWeeklyCheckIn } from './lib/coach'
import { seedIfEmpty } from './lib/profile'
import type { TabId } from './lib/types'
import { todayISO } from './lib/util'
import TodayPage from './features/today/TodayPage'
import FoodPage from './features/food/FoodPage'
import TrendsPage from './features/trends/TrendsPage'
import TrainPage from './features/train/TrainPage'
import SettingsPage from './features/settings/SettingsPage'

export interface PageProps {
  nav: (tab: TabId) => void
}

const PAGES: Record<TabId, ComponentType<PageProps>> = {
  today: TodayPage,
  food: FoodPage,
  trends: TrendsPage,
  train: TrainPage,
  settings: SettingsPage,
}

const TABS: { id: TabId; label: string; icon: JSX.Element }[] = [
  {
    id: 'today', label: 'Today',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></svg>,
  },
  {
    id: 'food', label: 'Food',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 3v7a2 2 0 0 0 2 2h0V3M9 3v9M7 12v9M16 3c-1.5 1-2.5 3.2-2.5 5.5 0 2 1 3.5 2.5 3.5s2.5-1.5 2.5-3.5C18.5 6.2 17.5 4 16 3ZM16 12v9" /></svg>,
  },
  {
    id: 'trends', label: 'Trends',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 17l5-5 4 3 8-8" /><path d="M15 7h5v5" /></svg>,
  },
  {
    id: 'train', label: 'Train',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 9v6M8 7v10M16 7v10M20 9v6M8 12h8" /></svg>,
  },
  {
    id: 'settings', label: 'Settings',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></svg>,
  },
]

export default function App() {
  const [tab, setTab] = useState<TabId>('today')
  const [ready, setReady] = useState(false)
  const [day, setDay] = useState(todayISO())

  useEffect(() => {
    ;(async () => {
      await seedIfEmpty()
      await ensureWeeklyCheckIn()
      setReady(true)
    })().catch((e) => {
      console.error('boot failed', e)
      setReady(true) // show the app anyway; pages handle missing data
    })
  }, [])

  // iOS keeps installed PWAs suspended for days. On resume: roll pages over
  // to the new date (the key remounts them) and run the weekly check-in that
  // boot would otherwise only fire on a cold start.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const now = todayISO()
      setDay((d) => (d === now ? d : now))
      ensureWeeklyCheckIn().catch((e) => console.error('check-in on resume failed', e))
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  if (!ready) return <div className="boot">FURNACE</div>

  const Page = PAGES[tab]

  return (
    <div className="app">
      <main className="page-wrap">
        <Page key={day} nav={setTab} />
      </main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)} aria-label={t.label}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
