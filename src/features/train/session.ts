import type {
  Exercise, ISODate, ProgramBlock, ProgramDay, SetEntry, WorkoutSession,
} from '../../lib/types'
import { todayISO, uid } from '../../lib/util'

/* Draft-session model for the Train page. Pure logic — no React. */

export const DRAFT_KEY = 'furnace-active-session'
export const REST_DEFAULT_S = 120
export const REST_MOBILITY_S = 45

export interface DraftExercise {
  exerciseId: string
  name: string
  sets: SetEntry[]
  targetSets: number
  repsLow: number
  repsHigh: number
  note?: string
  /** lb added because last session hit the top of the rep range on every set */
  progressedLb?: number
}

export interface RestState {
  until: number // epoch ms
}

export interface DraftSession {
  id: string
  date: ISODate
  name: string
  programDayId?: string
  startedAt: number
  exercises: DraftExercise[]
  current: number
  rest: RestState | null
}

/** Sets from the most recent session containing this exercise (done sets preferred). */
export function lastSetsFor(exerciseId: string, workouts: WorkoutSession[]): SetEntry[] | null {
  // getWorkouts() returns newest first; be defensive anyway.
  const sorted = [...workouts].sort((a, b) => b.startedAt - a.startedAt)
  for (const w of sorted) {
    const entry = w.entries.find((e) => e.exerciseId === exerciseId)
    if (entry && entry.sets.length > 0) {
      const done = entry.sets.filter((s) => s.done)
      return done.length ? done : entry.sets
    }
  }
  return null
}

/**
 * Build one draft exercise. Weights prefill from the last session; if every
 * set last time reached progression.maxReps, prefill +incrementLb (earned).
 * Reps prefill to the block's repsLow.
 */
export function buildDraftExercise(
  ex: Exercise,
  block: ProgramBlock | null,
  workouts: WorkoutSession[],
): DraftExercise {
  const last = lastSetsFor(ex.id, workouts)
  const nSets = block?.sets ?? last?.length ?? (ex.isMobility ? 2 : 3)
  const repsLow = block?.repsLow ?? ex.progression?.minReps ?? (ex.isMobility ? 10 : 8)
  const repsHigh = block?.repsHigh ?? ex.progression?.maxReps ?? repsLow
  const inc = ex.progression?.incrementLb ?? 0
  const earned =
    !!last && !!ex.progression && inc > 0 &&
    last.every((s) => s.reps >= ex.progression!.maxReps)
  const bump = earned ? inc : 0
  const fallbackW = last?.length ? last[last.length - 1].weight : 0
  const sets: SetEntry[] = Array.from({ length: Math.max(1, nSets) }, (_, i) => ({
    weight: Math.max(0, (last?.[i]?.weight ?? fallbackW) + bump),
    reps: repsLow,
    done: false,
  }))
  const out: DraftExercise = {
    exerciseId: ex.id, name: ex.name, sets,
    targetSets: Math.max(1, nSets), repsLow, repsHigh,
  }
  if (block?.note) out.note = block.note
  if (earned) out.progressedLb = inc
  return out
}

/** Build a full draft from a program day (or an empty session when day is null). */
export function buildDraft(
  day: ProgramDay | null,
  exercises: Exercise[],
  workouts: WorkoutSession[],
): DraftSession {
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const drafts: DraftExercise[] = []
  if (day) {
    for (const b of day.blocks) {
      const ex = byId.get(b.exerciseId)
      if (ex) drafts.push(buildDraftExercise(ex, b, workouts))
    }
  }
  const d: DraftSession = {
    id: uid(),
    date: todayISO(),
    name: day?.name ?? 'Empty session',
    startedAt: Date.now(),
    exercises: drafts,
    current: 0,
    rest: null,
  }
  if (day) d.programDayId = day.id
  return d
}

/** Strip undone (prefilled) sets and empty exercises; stamp the end time. */
export function finalizeDraft(d: DraftSession): WorkoutSession {
  const entries = d.exercises
    .map((e) => ({ exerciseId: e.exerciseId, name: e.name, sets: e.sets.filter((s) => s.done) }))
    .filter((e) => e.sets.length > 0)
  const w: WorkoutSession = {
    id: d.id, date: d.date, name: d.name,
    startedAt: d.startedAt, endedAt: Date.now(), entries,
  }
  if (d.programDayId) w.programDayId = d.programDayId
  return w
}

// ---------- crash-safe persistence ----------

// Bump when DraftSession's shape changes; loadDraft drops drafts written by
// an incompatible earlier build instead of resuming them into a crash.
const DRAFT_VERSION = 1

export function loadDraft(): DraftSession | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { v?: number; d?: DraftSession }
    if (!parsed || typeof parsed !== 'object' || parsed.v !== DRAFT_VERSION) return null
    const d = parsed.d as DraftSession
    if (!d || typeof d !== 'object') return null
    if (!Array.isArray(d.exercises) || typeof d.startedAt !== 'number' || typeof d.name !== 'string') return null
    d.current = Math.min(Math.max(0, d.current ?? 0), Math.max(0, d.exercises.length - 1))
    if (d.rest && (typeof d.rest.until !== 'number' || d.rest.until <= Date.now())) d.rest = null
    return d
  } catch {
    return null
  }
}

export function saveDraft(d: DraftSession): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: DRAFT_VERSION, d }))
  } catch { /* storage full/blocked — session still works in memory */ }
}

export function clearDraft(): void {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
}

// ---------- small formatting/summary helpers ----------

export function fmtClock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function fmtTimeHM(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export function completedSetCount(w: WorkoutSession): number {
  return w.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0)
}

export function durationMin(w: WorkoutSession): number | null {
  if (!w.endedAt || w.endedAt <= w.startedAt) return null
  return Math.max(1, Math.round((w.endedAt - w.startedAt) / 60000))
}

export function restSecondsFor(ex: Exercise | undefined): number {
  return ex?.isMobility ? REST_MOBILITY_S : REST_DEFAULT_S
}

/** "3 × 8–12" (en dash) or "2 × 15" when the range is a single value. */
export function fmtTarget(e: DraftExercise): string {
  const range = e.repsLow === e.repsHigh ? `${e.repsLow}` : `${e.repsLow}–${e.repsHigh}`
  return `${e.targetSets} × ${range}`
}
