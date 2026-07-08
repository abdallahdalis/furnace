import { useEffect, useMemo, useState } from 'react'
import { Card, Empty, ListRow, Sheet, Stepper } from '../../components/ui'
import type { Exercise, WorkoutSession } from '../../lib/types'
import {
  buildDraftExercise, fmtClock, fmtTarget, restSecondsFor, type DraftSession,
} from './session'
import { useWakeLock } from './useWakeLock'

/*
 * Focus flow: one exercise at a time, big steppers, big Done toggles,
 * rest timer pinned above the tab bar. Built for one-handed gym use.
 */

export default function ActiveSession({ draft, update, exercises, workouts, onFinish, onAbandon }: {
  draft: DraftSession
  update: (fn: (d: DraftSession) => DraftSession) => void
  exercises: Exercise[]
  workouts: WorkoutSession[]
  onFinish: () => void
  onAbandon: () => void
}) {
  useWakeLock(true)

  const [now, setNow] = useState(() => Date.now())
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [query, setQuery] = useState('')

  const exMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises])

  const n = draft.exercises.length
  const idx = Math.min(draft.current, Math.max(0, n - 1))
  const cur = n > 0 ? draft.exercises[idx] : null
  const curEx = cur ? exMap.get(cur.exerciseId) : undefined

  // ---------- rest timer ----------
  const restUntil = draft.rest?.until ?? null

  useEffect(() => {
    if (restUntil === null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [restUntil])

  useEffect(() => {
    if (restUntil !== null && now >= restUntil) {
      update((d) => ({ ...d, rest: null }))
    }
  }, [now, restUntil, update])

  const restRemaining = restUntil !== null ? Math.ceil((restUntil - now) / 1000) : 0
  const restActive = restUntil !== null && restRemaining > 0

  // ---------- mutations ----------
  const setSet = (si: number, patch: Partial<{ weight: number; reps: number; done: boolean }>) => {
    update((d) => {
      const exs = d.exercises.map((e, i) =>
        i === idx ? { ...e, sets: e.sets.map((s, j) => (j === si ? { ...s, ...patch } : s)) } : e)
      return { ...d, exercises: exs }
    })
  }

  const toggleDone = (si: number) => {
    if (!cur) return
    const nowDone = !cur.sets[si].done
    setSet(si, { done: nowDone })
    if (nowDone) {
      const secs = restSecondsFor(curEx)
      update((d) => ({ ...d, rest: { until: Date.now() + secs * 1000 } }))
    }
  }

  const addSet = () => {
    if (!cur) return
    const lastSet = cur.sets[cur.sets.length - 1]
    update((d) => {
      const exs = d.exercises.map((e, i) =>
        i === idx
          ? { ...e, sets: [...e.sets, { weight: lastSet?.weight ?? 0, reps: lastSet?.reps ?? cur.repsLow, done: false }] }
          : e)
      return { ...d, exercises: exs }
    })
  }

  const jump = (i: number) => {
    update((d) => ({ ...d, current: Math.min(Math.max(0, i), Math.max(0, d.exercises.length - 1)) }))
    setOverviewOpen(false)
  }

  const addExercise = (ex: Exercise) => {
    update((d) => ({
      ...d,
      exercises: [...d.exercises, buildDraftExercise(ex, null, workouts)],
      current: d.exercises.length,
    }))
    setAddOpen(false)
    setOverviewOpen(false)
    setQuery('')
  }

  // ---------- add-exercise search ----------
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return exercises
    return exercises.filter((e) =>
      e.name.toLowerCase().includes(q) || (e.equipment ?? '').toLowerCase().includes(q))
  }, [exercises, query])

  const doneCount = (i: number) => draft.exercises[i].sets.filter((s) => s.done).length

  return (
    <div style={{ paddingBottom: restActive ? 76 : 0 }}>
      <div className="row-between" style={{ marginBottom: 12 }}>
        <div>
          <div className="page-title" style={{ margin: 0 }}>Session</div>
          <div className="small dim" style={{ marginTop: 2 }}>{draft.name}</div>
        </div>
        <button className="btn ghost" onClick={onAbandon}>Abandon</button>
      </div>

      {cur ? (
        <>
          <Card>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
              {curEx?.isMobility && <span className="chip">mobility</span>}
              {cur.progressedLb !== undefined && (
                <span className="chip">+{cur.progressedLb} lb — progression earned</span>
              )}
            </div>
            <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.01em' }}>
              {cur.name}
            </div>
            {curEx?.cues && (
              <div className="small dim" style={{ marginTop: 6 }}>{curEx.cues}</div>
            )}
            <div className="row" style={{ marginTop: 10, gap: 8 }}>
              <span className="mono" style={{ fontSize: 17, fontWeight: 600 }}>{fmtTarget(cur)}</span>
              {cur.note && <span className="small faint">{cur.note}</span>}
            </div>
          </Card>

          <Card title="Sets">
            {cur.sets.map((s, si) => (
              <div key={si} style={{ padding: '10px 0', borderTop: si > 0 ? '1px solid var(--line)' : 'none' }}>
                <div className="row-between">
                  <span className="mono faint" style={{ fontSize: 13, fontWeight: 600, letterSpacing: '0.08em' }}>
                    SET {si + 1}
                  </span>
                  <button
                    className={`btn${s.done ? ' primary' : ''}`}
                    style={{ minWidth: 96 }}
                    onClick={() => toggleDone(si)}
                    aria-pressed={s.done}
                  >
                    {s.done ? 'Done ✓' : 'Done'}
                  </button>
                </div>
                <div className="row-between" style={{ marginTop: 8 }}>
                  <div>
                    <div className="num-label" style={{ marginBottom: 4 }}>lb</div>
                    <Stepper value={s.weight} step={5} min={0} onChange={(v) => setSet(si, { weight: v })} />
                  </div>
                  <div>
                    <div className="num-label" style={{ marginBottom: 4 }}>reps</div>
                    <Stepper value={s.reps} step={1} min={0} onChange={(v) => setSet(si, { reps: v })} />
                  </div>
                </div>
              </div>
            ))}
            <button className="btn ghost block" style={{ marginTop: 4 }} onClick={addSet}>Add set</button>
          </Card>

          <div className="row" style={{ gap: 10, marginBottom: 12 }}>
            <button className="btn" style={{ flex: 1 }} disabled={idx === 0} onClick={() => jump(idx - 1)}>
              Prev
            </button>
            <button
              className="btn ghost"
              style={{ flex: 1, flexDirection: 'column', gap: 0 }}
              onClick={() => setOverviewOpen(true)}
              aria-label="Session overview"
            >
              <span className="mono" style={{ fontSize: 17, fontWeight: 700 }}>{idx + 1}/{n}</span>
              <span className="faint" style={{ fontSize: 11 }}>overview</span>
            </button>
            <button className="btn" style={{ flex: 1 }} disabled={idx >= n - 1} onClick={() => jump(idx + 1)}>
              Next
            </button>
          </div>
        </>
      ) : (
        <Card>
          <Empty>No exercises yet. Add one to begin.</Empty>
        </Card>
      )}

      <button className="btn block" style={{ marginBottom: 10 }} onClick={() => setAddOpen(true)}>
        Add exercise
      </button>
      <button className="btn primary block" onClick={onFinish}>Finish session</button>

      {restActive && (
        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 'calc(64px + var(--safe-bottom))', zIndex: 45, padding: '0 12px' }}>
          <div
            style={{
              maxWidth: 560, margin: '0 auto',
              background: 'var(--card-2)', border: '1px solid var(--line-strong)',
              borderRadius: 'var(--radius)', padding: '8px 12px',
              display: 'flex', alignItems: 'center', gap: 10,
              boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
            }}
          >
            <span className="num-label">Rest</span>
            <span className="mono" style={{ fontSize: 26, fontWeight: 640, flex: 1, textAlign: 'center' }}>
              {fmtClock(restRemaining)}
            </span>
            <button
              className="btn"
              onClick={() => update((d) => (d.rest ? { ...d, rest: { until: d.rest.until + 15000 } } : d))}
            >
              +15s
            </button>
            <button className="btn ghost" onClick={() => update((d) => ({ ...d, rest: null }))}>
              Skip
            </button>
          </div>
        </div>
      )}

      <Sheet open={overviewOpen} onClose={() => setOverviewOpen(false)} title="Session overview">
        {draft.exercises.map((e, i) => {
          const ex = exMap.get(e.exerciseId)
          const dn = doneCount(i)
          return (
            <ListRow
              key={`${e.exerciseId}-${i}`}
              title={(
                <span style={{ fontWeight: i === idx ? 700 : 500 }}>
                  {e.name}{' '}
                  {ex?.isMobility && <span className="chip">mobility</span>}
                </span>
              )}
              sub={<span className="mono">{fmtTarget(e)}</span>}
              right={(
                <span className="mono" style={{ color: dn >= e.sets.length ? 'var(--text)' : 'var(--dim)' }}>
                  {dn}/{e.sets.length}
                </span>
              )}
              onClick={() => jump(i)}
            />
          )
        })}
        {draft.exercises.length === 0 && <Empty>Nothing here yet.</Empty>}
        <button className="btn block" style={{ marginTop: 12 }} onClick={() => setAddOpen(true)}>
          Add exercise
        </button>
      </Sheet>

      <Sheet open={addOpen} onClose={() => { setAddOpen(false); setQuery('') }} title="Add exercise">
        <input
          placeholder="Search exercises"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ marginBottom: 8 }}
        />
        {filtered.map((ex) => (
          <ListRow
            key={ex.id}
            title={(
              <span>
                {ex.name}{' '}
                {ex.isMobility && <span className="chip">mobility</span>}
              </span>
            )}
            sub={ex.equipment}
            onClick={() => addExercise(ex)}
          />
        ))}
        {filtered.length === 0 && <Empty>No exercise matches “{query}”.</Empty>}
      </Sheet>
    </div>
  )
}
