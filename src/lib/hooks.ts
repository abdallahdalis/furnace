import { useCallback, useEffect, useState } from 'react'
import { getSettings, onDbChange, saveSettings } from './db'
import type { Settings } from './types'

/**
 * Query IndexedDB and stay fresh: re-runs on any db write (via onDbChange)
 * and whenever `deps` change. Pass the query inline; identity churn is fine
 * because the effect keys off `deps`, not the function.
 */
export function useDbData<T>(query: () => Promise<T>, deps: unknown[] = []): { data: T | undefined; reload: () => void } {
  const [data, setData] = useState<T | undefined>(undefined)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  useEffect(() => {
    let alive = true
    query().then((d) => { if (alive) setData(d) }).catch((e) => console.error('useDbData query failed', e))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps])
  useEffect(() => onDbChange(reload), [reload])
  return { data, reload }
}

export function useSettings(): { settings: Settings | null; save: (s: Settings) => Promise<void> } {
  const { data } = useDbData(getSettings)
  return { settings: data ?? null, save: saveSettings }
}
