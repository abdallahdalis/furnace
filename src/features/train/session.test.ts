import { describe, expect, it } from 'vitest'
import type { Exercise, ProgramBlock, WorkoutSession } from '../../lib/types'
import {
  buildDraft, buildDraftExercise, finalizeDraft, fmtClock, fmtTarget,
  lastSetsFor, restSecondsFor,
} from './session'
import { SEED_EXERCISES, SEED_PROGRAM } from '../../lib/program'

const landmine: Exercise = SEED_EXERCISES.find((e) => e.id === 'landmine-press')!
const deadBug: Exercise = SEED_EXERCISES.find((e) => e.id === 'dead-bug')!
const wallSlide: Exercise = SEED_EXERCISES.find((e) => e.id === 'mob-wall-slide')!

const block: ProgramBlock = { exerciseId: 'landmine-press', sets: 3, repsLow: 8, repsHigh: 12 }

function session(entries: WorkoutSession['entries'], startedAt = 1000): WorkoutSession {
  return { id: `w${startedAt}`, date: '2026-07-01', name: 'Day A', startedAt, endedAt: startedAt + 1, entries }
}

describe('lastSetsFor', () => {
  it('returns null with no history', () => {
    expect(lastSetsFor('landmine-press', [])).toBeNull()
  })
  it('picks the most recent session containing the exercise, done sets only', () => {
    const older = session([{ exerciseId: 'landmine-press', name: 'LP', sets: [{ weight: 40, reps: 8, done: true }] }], 1)
    const newer = session([{
      exerciseId: 'landmine-press', name: 'LP',
      sets: [{ weight: 50, reps: 8, done: true }, { weight: 50, reps: 5, done: false }],
    }], 2)
    const sets = lastSetsFor('landmine-press', [older, newer]) // unsorted on purpose
    expect(sets).toEqual([{ weight: 50, reps: 8, done: true }])
  })
})

describe('buildDraftExercise', () => {
  it('defaults to weight 0 and repsLow with no history', () => {
    const d = buildDraftExercise(landmine, block, [])
    expect(d.sets).toHaveLength(3)
    expect(d.sets.every((s) => s.weight === 0 && s.reps === 8 && !s.done)).toBe(true)
    expect(d.progressedLb).toBeUndefined()
  })

  it('prefills last weights per set, reps to repsLow, when progression not earned', () => {
    const hist = [session([{
      exerciseId: 'landmine-press', name: 'LP',
      sets: [{ weight: 50, reps: 12, done: true }, { weight: 50, reps: 10, done: true }, { weight: 45, reps: 9, done: true }],
    }])]
    const d = buildDraftExercise(landmine, block, hist)
    expect(d.sets.map((s) => s.weight)).toEqual([50, 50, 45])
    expect(d.sets.every((s) => s.reps === 8)).toBe(true)
    expect(d.progressedLb).toBeUndefined()
  })

  it('adds incrementLb when every last set hit maxReps', () => {
    const hist = [session([{
      exerciseId: 'landmine-press', name: 'LP',
      sets: [{ weight: 50, reps: 12, done: true }, { weight: 50, reps: 12, done: true }, { weight: 50, reps: 13, done: true }],
    }])]
    const d = buildDraftExercise(landmine, block, hist) // incrementLb 5
    expect(d.sets.map((s) => s.weight)).toEqual([55, 55, 55])
    expect(d.progressedLb).toBe(5)
  })

  it('never flags progression when incrementLb is 0 (bodyweight)', () => {
    const hist = [session([{
      exerciseId: 'dead-bug', name: 'DB',
      sets: [{ weight: 0, reps: 12, done: true }, { weight: 0, reps: 12, done: true }],
    }])]
    const d = buildDraftExercise(deadBug, { exerciseId: 'dead-bug', sets: 3, repsLow: 8, repsHigh: 12 }, hist)
    expect(d.progressedLb).toBeUndefined()
    expect(d.sets.every((s) => s.weight === 0)).toBe(true)
  })

  it('repeats the last known weight when the block asks for more sets than last time', () => {
    const hist = [session([{
      exerciseId: 'landmine-press', name: 'LP',
      sets: [{ weight: 45, reps: 9, done: true }],
    }])]
    const d = buildDraftExercise(landmine, block, hist)
    expect(d.sets.map((s) => s.weight)).toEqual([45, 45, 45])
  })
})

describe('buildDraft', () => {
  it('builds one entry per block for a program day', () => {
    const dayA = SEED_PROGRAM.find((d) => d.id === 'day-a')!
    const draft = buildDraft(dayA, SEED_EXERCISES, [])
    expect(draft.exercises).toHaveLength(dayA.blocks.length)
    expect(draft.programDayId).toBe('day-a')
    expect(draft.current).toBe(0)
    expect(draft.rest).toBeNull()
  })
  it('builds an empty session when day is null', () => {
    const draft = buildDraft(null, SEED_EXERCISES, [])
    expect(draft.exercises).toHaveLength(0)
    expect(draft.programDayId).toBeUndefined()
    expect(draft.name).toBe('Empty session')
  })
})

describe('finalizeDraft', () => {
  it('strips undone sets and empty exercises, stamps endedAt', () => {
    const draft = buildDraft(SEED_PROGRAM.find((d) => d.id === 'day-a')!, SEED_EXERCISES, [])
    draft.exercises[3].sets[0].done = true // landmine set 1
    draft.exercises[3].sets[0].weight = 45
    const w = finalizeDraft(draft)
    expect(w.entries).toHaveLength(1)
    expect(w.entries[0].exerciseId).toBe('landmine-press')
    expect(w.entries[0].sets).toHaveLength(1)
    expect(w.endedAt).toBeGreaterThanOrEqual(w.startedAt)
  })
})

describe('formatting + rest', () => {
  it('fmtClock renders MM:SS', () => {
    expect(fmtClock(120)).toBe('02:00')
    expect(fmtClock(5)).toBe('00:05')
    expect(fmtClock(-3)).toBe('00:00')
  })
  it('fmtTarget collapses single-value ranges', () => {
    const d = buildDraftExercise(landmine, block, [])
    expect(fmtTarget(d)).toBe('3 × 8–12')
    const m = buildDraftExercise(wallSlide, { exerciseId: 'mob-wall-slide', sets: 2, repsLow: 10, repsHigh: 10 }, [])
    expect(fmtTarget(m)).toBe('2 × 10')
  })
  it('mobility rests 45s, lifts 120s', () => {
    expect(restSecondsFor(wallSlide)).toBe(45)
    expect(restSecondsFor(landmine)).toBe(120)
    expect(restSecondsFor(undefined)).toBe(120)
  })
})
