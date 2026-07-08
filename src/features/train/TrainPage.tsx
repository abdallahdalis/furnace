import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PageProps } from '../../App'
import { BigStat, Card, Empty, ListRow, Sheet } from '../../components/ui'
import { epley1RM } from '../../lib/algorithm'
import { deleteWorkout, getExercises, getProgramDays, getWorkouts, putWorkout } from '../../lib/db'
import { useDbData } from '../../lib/hooks'
import type { Exercise, ProgramDay, WorkoutSession } from '../../lib/types'
import { fmtDateLong } from '../../lib/util'
import ActiveSession from './ActiveSession'
import {
  buildDraft, clearDraft, completedSetCount, durationMin, finalizeDraft,
  fmtTimeHM, loadDraft, saveDraft, type DraftSession,
} from './session'

export default function TrainPage(_props: PageProps) {
  const { data: days } = useDbData(getProgramDays)
  const { data: exercises } = useDbData(getExercises)
  const { data: workouts } = useDbData(getWorkouts)

  const [draft, setDraft] = useState<DraftSession | null>(null)
  // A previously interrupted session found in localStorage — offer to resume.
  const [pending, setPending] = useState<DraftSession | null>(() => loadDraft())
  const [detail, setDetail] = useState<WorkoutSession | null>(null)

  // Crash safety: persist every draft change.
  useEffect(() => {
    if (draft) saveDraft(draft)
  }, [draft])

  const update = useCallback((fn: (d: DraftSession) => DraftSession) => {
    setDraft((d) => (d ? fn(d) : d))
  }, [])

  const exMap = useMemo(() => new Map((exercises ?? []).map((e) => [e.id, e])), [exercises])

  const start = (day: ProgramDay | null) => {
    if (pending && !window.confirm('An unfinished session exists and will be discarded. Start a new one?')) return
    const d = buildDraft(day, exercises ?? [], workouts ?? [])
    setPending(null)
    saveDraft(d)
    setDraft(d)
  }

  const finish = async () => {
    if (!draft) return
    const session = finalizeDraft(draft)
    if (session.entries.length === 0) {
      if (!window.confirm('No sets were marked done. Discard this session?')) return
      clearDraft()
      setDraft(null)
      return
    }
    await putWorkout(session)
    clearDraft()
    setDraft(null)
  }

  const abandon = () => {
    if (!window.confirm('Abandon this session? Its sets will be lost.')) return
    clearDraft()
    setDraft(null)
  }

  const removeWorkout = async (w: WorkoutSession) => {
    if (!window.confirm(`Delete "${w.name}" from ${fmtDateLong(w.date)}? This cannot be undone.`)) return
    await deleteWorkout(w.id)
    setDetail(null)
  }

  // ---------- active session mode ----------
  if (draft) {
    return (
      <ActiveSession
        draft={draft}
        update={update}
        exercises={exercises ?? []}
        workouts={workouts ?? []}
        onFinish={() => { void finish() }}
        onAbandon={abandon}
      />
    )
  }

  // ---------- home mode ----------
  const loading = days === undefined || exercises === undefined || workouts === undefined
  const last = workouts && workouts.length > 0 ? workouts[0] : null

  return (
    <>
      <div className="page-title">Train</div>

      {loading ? (
        <Card><Empty>Loading…</Empty></Card>
      ) : (
        <>
          {pending && (
            <Card title="Session in progress">
              <div style={{ fontWeight: 600 }}>{pending.name}</div>
              <div className="small dim" style={{ marginBottom: 12 }}>
                Resume session from <span className="mono">{fmtTimeHM(pending.startedAt)}</span>?
              </div>
              <div className="row" style={{ gap: 10 }}>
                <button
                  className="btn primary"
                  style={{ flex: 1 }}
                  onClick={() => { setDraft(pending); setPending(null) }}
                >
                  Resume
                </button>
                <button
                  className="btn ghost"
                  style={{ flex: 1 }}
                  onClick={() => {
                    if (!window.confirm('Discard the unfinished session?')) return
                    clearDraft()
                    setPending(null)
                  }}
                >
                  Discard
                </button>
              </div>
            </Card>
          )}

          <Card title="Program">
            <div className="small dim" style={{ marginBottom: 4 }}>
              Mobility first, every session. Overhead work stays conservative.
            </div>
            {days.length === 0 ? (
              <Empty>No program found. Reset data in Settings to reseed it.</Empty>
            ) : (
              days.map((day) => <ProgramDayRow key={day.id} day={day} exMap={exMap} onStart={() => start(day)} />)
            )}
            <button className="btn ghost block" style={{ marginTop: 8 }} onClick={() => start(null)}>
              Start empty session
            </button>
          </Card>

          {last && (
            <Card title="Last session" onClick={() => setDetail(last)}>
              <div style={{ fontWeight: 600 }}>{last.name}</div>
              <div className="small dim" style={{ marginBottom: 10 }}>{fmtDateLong(last.date)}</div>
              <div className="grid-2">
                <BigStat label="Sets" value={completedSetCount(last)} size="lg" />
                <BigStat
                  label="Duration"
                  value={durationMin(last) ?? '—'}
                  sub={durationMin(last) !== null ? 'min' : undefined}
                  size="lg"
                />
              </div>
            </Card>
          )}

          <Card title="History">
            {workouts.length === 0 ? (
              <Empty>No sessions yet. Start one above — it lands here when you finish.</Empty>
            ) : (
              workouts.slice(0, 50).map((w) => {
                const dur = durationMin(w)
                return (
                  <ListRow
                    key={w.id}
                    title={w.name}
                    sub={<>{fmtDateLong(w.date)}{dur !== null && <> · <span className="mono">{dur}</span> min</>}</>}
                    right={<span className="mono">{completedSetCount(w)} sets</span>}
                    onClick={() => setDetail(w)}
                  />
                )
              })
            )}
          </Card>
        </>
      )}

      <Sheet open={detail !== null} onClose={() => setDetail(null)} title={detail?.name}>
        {detail && (
          <WorkoutDetail w={detail} exMap={exMap} onDelete={() => { void removeWorkout(detail) }} />
        )}
      </Sheet>
    </>
  )
}

function ProgramDayRow({ day, exMap, onStart }: {
  day: ProgramDay
  exMap: Map<string, Exercise>
  onStart: () => void
}) {
  const blockExs = day.blocks.map((b) => exMap.get(b.exerciseId)).filter((e): e is Exercise => !!e)
  const mains = blockExs.filter((e) => !e.isMobility).map((e) => e.name)
  const pureMobility = mains.length === 0
  const sub = (pureMobility ? blockExs.map((e) => e.name) : mains).join(' · ')
  return (
    <ListRow
      title={(
        <span>
          {day.name}{' '}
          {pureMobility && <span className="chip">mobility</span>}
        </span>
      )}
      sub={sub}
      right={(
        <button className="btn" onClick={(e) => { e.stopPropagation(); onStart() }}>
          Start
        </button>
      )}
      onClick={onStart}
    />
  )
}

function WorkoutDetail({ w, exMap, onDelete }: {
  w: WorkoutSession
  exMap: Map<string, Exercise>
  onDelete: () => void
}) {
  const dur = durationMin(w)
  return (
    <>
      <div className="small dim" style={{ marginBottom: 4 }}>
        {fmtDateLong(w.date)} · <span className="mono">{completedSetCount(w)}</span> sets
        {dur !== null && <> · <span className="mono">{dur}</span> min</>}
      </div>
      {w.entries.length === 0 && <Empty>No sets were recorded in this session.</Empty>}
      {w.entries.map((e, i) => {
        const ex = exMap.get(e.exerciseId)
        const lifted = e.sets.filter((s) => s.weight > 0)
        const best = lifted.length
          ? Math.round(Math.max(...lifted.map((s) => epley1RM(s.weight, s.reps))))
          : null
        return (
          <div key={`${e.exerciseId}-${i}`} style={{ padding: '10px 0', borderTop: i > 0 ? '1px solid var(--line)' : 'none' }}>
            <div className="row" style={{ gap: 8 }}>
              <span style={{ fontWeight: 600 }}>{e.name}</span>
              {ex?.isMobility && <span className="chip">mobility</span>}
            </div>
            <div className="mono small dim" style={{ marginTop: 4 }}>
              {e.sets.map((s) => (s.weight > 0 ? `${s.weight}×${s.reps}` : `${s.reps} reps`)).join(' · ')}
            </div>
            {best !== null && (
              <div className="small faint" style={{ marginTop: 2 }}>
                e1RM (Epley): <span className="mono dim">{best} lb</span>
              </div>
            )}
          </div>
        )
      })}
      <button className="btn danger block" style={{ margin: '16px 0 4px' }} onClick={onDelete}>
        Delete session
      </button>
    </>
  )
}
