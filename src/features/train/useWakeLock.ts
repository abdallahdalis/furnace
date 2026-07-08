import { useEffect, useRef } from 'react'

/* Minimal structural types so this compiles regardless of lib.dom version. */
interface WakeLockSentinelLike { release(): Promise<void> }
interface WakeLockLike { request(type: 'screen'): Promise<WakeLockSentinelLike> }

/**
 * Keep the screen awake while `active` (gym use: phone propped on a bench).
 * The OS releases the lock when the tab is hidden, so we reacquire on
 * visibilitychange. No-ops silently on unsupported browsers.
 */
export function useWakeLock(active: boolean): void {
  const sentinel = useRef<WakeLockSentinelLike | null>(null)

  useEffect(() => {
    if (!active) return
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock
    if (!wakeLock) return
    let cancelled = false

    const acquire = async () => {
      try {
        const s = await wakeLock.request('screen')
        if (cancelled) {
          s.release().catch(() => {})
        } else {
          sentinel.current = s
        }
      } catch {
        /* denied (low battery mode) or unsupported — visual timer still works */
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire()
    }

    void acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      sentinel.current?.release().catch(() => {})
      sentinel.current = null
    }
  }, [active])
}
