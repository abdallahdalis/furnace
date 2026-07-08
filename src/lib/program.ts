import type { Exercise, ProgramDay } from './types'

/**
 * Seed program — a shoulder-conservative, posture-focused template.
 * Design principles baked in (edit freely in the app):
 * - Overhead pressing stays conservative: landmine and high-incline angles
 *   first, slow progression, pain-free range only. No overhead-barbell max
 *   work, no pike/steep-decline/archer push-ups. A sensible default for anyone
 *   reintroducing pressing after a shoulder issue.
 * - Posterior-chain and anti-tilt work (hip thrusts, RDLs, dead bugs, Pallof
 *   presses) is programmed as structural work in every session rather than
 *   optional accessories — helpful for anterior pelvic tilt.
 * - Every session opens with shoulder mobility.
 */

export const SEED_EXERCISES: Exercise[] = [
  // --- mobility (every session opens with these; also a daily standalone) ---
  { id: 'mob-band-pullapart', name: 'Band pull-apart', equipment: 'band', isMobility: true, cues: '2×15. Squeeze shoulder blades, slow return.' },
  { id: 'mob-wall-slide', name: 'Wall slide', equipment: 'none', isMobility: true, cues: '2×10. Forearms on wall, slide up only through pain-free range.' },
  { id: 'mob-side-er', name: 'Side-lying external rotation', equipment: 'light dumbbell', isMobility: true, cues: '2×12/side, light. Elbow pinned to ribs.' },
  { id: 'mob-doorway-pec', name: 'Doorway pec stretch', equipment: 'none', isMobility: true, cues: '2×30s/side. Gentle — no pinching in the front of the shoulder.' },
  { id: 'mob-hip-flexor', name: 'Half-kneeling hip flexor stretch', equipment: 'none', isMobility: true, cues: '2×30s/side. Squeeze glute, ribs down — this is APT work.' },
  { id: 'mob-thoracic', name: 'Thoracic extension over roller', equipment: 'foam roller', isMobility: true, cues: '2×8. Extend upper back only, ribs down.' },

  // --- structural core (APT correction) ---
  { id: 'dead-bug', name: 'Dead bug', equipment: 'none', cues: 'Low back pressed flat into floor the whole set. Slow.', progression: { minReps: 8, maxReps: 12, incrementLb: 0 } },
  { id: 'pallof-press', name: 'Pallof press', equipment: 'cable or band', cues: 'Resist rotation, ribs stacked over pelvis.', progression: { minReps: 10, maxReps: 15, incrementLb: 5 } },

  // --- pressing (conservative shoulder reintroduction) ---
  { id: 'landmine-press', name: 'Landmine press', equipment: 'barbell + landmine', cues: 'Half-kneeling. The safe overhead angle — press up-and-forward. Stop shy of any pinch. Progress load slowly.', progression: { minReps: 8, maxReps: 12, incrementLb: 5 } },
  { id: 'hi-incline-db-press', name: 'High-incline DB press', equipment: 'dumbbells + bench ~60°', cues: 'Elbows slightly tucked. Range only where pain-free — depth is earned, not forced.', progression: { minReps: 8, maxReps: 12, incrementLb: 5 } },
  { id: 'flat-db-press', name: 'Flat DB press', equipment: 'dumbbells + bench', cues: 'Controlled descent, no bounce. Neutral-ish grip if the shoulder prefers it.', progression: { minReps: 8, maxReps: 12, incrementLb: 5 } },

  // --- pulling (scapular control priority) ---
  { id: 'cs-row', name: 'Chest-supported row', equipment: 'dumbbells + incline bench', cues: 'Lead with the shoulder blade, pause at the top.', progression: { minReps: 10, maxReps: 12, incrementLb: 5 } },
  { id: 'lat-pulldown', name: 'Lat pulldown', equipment: 'cable stack', cues: 'Depress shoulder blades first, then pull. No yanking.', progression: { minReps: 8, maxReps: 12, incrementLb: 5 } },
  { id: 'one-arm-db-row', name: 'One-arm DB row', equipment: 'dumbbell + bench', cues: 'Square hips, pull to hip pocket.', progression: { minReps: 10, maxReps: 12, incrementLb: 5 } },
  { id: 'face-pull', name: 'Face pull', equipment: 'cable + rope', cues: 'Pull to eyebrows, external rotate at the end. Scap health work.', progression: { minReps: 12, maxReps: 15, incrementLb: 5 } },

  // --- lower body / hinge (APT structural mains) ---
  { id: 'hip-thrust', name: 'Barbell hip thrust', equipment: 'barbell + bench', cues: 'Posterior tilt at lockout — squeeze glutes, don\'t arch the low back.', progression: { minReps: 8, maxReps: 12, incrementLb: 10 } },
  { id: 'rdl', name: 'Romanian deadlift', equipment: 'barbell', cues: 'Hips back, lats on, soft knees. Stop where hamstrings end the range.', progression: { minReps: 8, maxReps: 10, incrementLb: 10 } },
  { id: 'goblet-squat', name: 'Goblet squat', equipment: 'dumbbell or kettlebell', cues: 'Ribs down, full-foot pressure.', progression: { minReps: 8, maxReps: 12, incrementLb: 5 } },
  { id: 'split-squat', name: 'DB split squat', equipment: 'dumbbells', cues: 'Slight forward lean, back glute squeezed (APT work in disguise).', progression: { minReps: 10, maxReps: 12, incrementLb: 5 } },

  // --- arms (optional finishers) ---
  { id: 'db-curl', name: 'DB curl', equipment: 'dumbbells', cues: 'No swing.', progression: { minReps: 10, maxReps: 15, incrementLb: 5 } },
  { id: 'triceps-pushdown', name: 'Triceps pushdown', equipment: 'cable', cues: 'Elbows pinned.', progression: { minReps: 10, maxReps: 15, incrementLb: 5 } },
]

export const SEED_PROGRAM: ProgramDay[] = [
  {
    id: 'day-a',
    name: 'Day A — Press + Posterior',
    blocks: [
      { exerciseId: 'mob-band-pullapart', sets: 2, repsLow: 15, repsHigh: 15 },
      { exerciseId: 'mob-wall-slide', sets: 2, repsLow: 10, repsHigh: 10 },
      { exerciseId: 'mob-hip-flexor', sets: 2, repsLow: 1, repsHigh: 1, note: '30s holds/side' },
      { exerciseId: 'landmine-press', sets: 3, repsLow: 8, repsHigh: 12, note: 'Conservative — leave 2+ reps in the tank' },
      { exerciseId: 'cs-row', sets: 3, repsLow: 10, repsHigh: 12 },
      { exerciseId: 'hip-thrust', sets: 3, repsLow: 8, repsHigh: 12 },
      { exerciseId: 'pallof-press', sets: 3, repsLow: 10, repsHigh: 15, note: 'per side' },
      { exerciseId: 'dead-bug', sets: 3, repsLow: 8, repsHigh: 12, note: 'per side' },
    ],
  },
  {
    id: 'day-b',
    name: 'Day B — Pull + Hinge',
    blocks: [
      { exerciseId: 'mob-band-pullapart', sets: 2, repsLow: 15, repsHigh: 15 },
      { exerciseId: 'mob-side-er', sets: 2, repsLow: 12, repsHigh: 12, note: 'per side, light' },
      { exerciseId: 'mob-thoracic', sets: 2, repsLow: 8, repsHigh: 8 },
      { exerciseId: 'lat-pulldown', sets: 3, repsLow: 8, repsHigh: 12 },
      { exerciseId: 'hi-incline-db-press', sets: 3, repsLow: 8, repsHigh: 12, note: 'Pain-free range only' },
      { exerciseId: 'rdl', sets: 3, repsLow: 8, repsHigh: 10 },
      { exerciseId: 'face-pull', sets: 3, repsLow: 12, repsHigh: 15 },
      { exerciseId: 'dead-bug', sets: 3, repsLow: 8, repsHigh: 12, note: 'per side' },
    ],
  },
  {
    id: 'day-c',
    name: 'Day C — Legs + Press',
    blocks: [
      { exerciseId: 'mob-band-pullapart', sets: 2, repsLow: 15, repsHigh: 15 },
      { exerciseId: 'mob-doorway-pec', sets: 2, repsLow: 1, repsHigh: 1, note: '30s holds/side' },
      { exerciseId: 'mob-hip-flexor', sets: 2, repsLow: 1, repsHigh: 1, note: '30s holds/side' },
      { exerciseId: 'goblet-squat', sets: 3, repsLow: 8, repsHigh: 12 },
      { exerciseId: 'split-squat', sets: 3, repsLow: 10, repsHigh: 12, note: 'per side' },
      { exerciseId: 'flat-db-press', sets: 3, repsLow: 8, repsHigh: 12 },
      { exerciseId: 'one-arm-db-row', sets: 3, repsLow: 10, repsHigh: 12, note: 'per side' },
      { exerciseId: 'pallof-press', sets: 3, repsLow: 10, repsHigh: 15, note: 'per side' },
    ],
  },
  {
    id: 'day-mobility',
    name: 'Daily Mobility (rest days)',
    blocks: [
      { exerciseId: 'mob-band-pullapart', sets: 2, repsLow: 15, repsHigh: 15 },
      { exerciseId: 'mob-wall-slide', sets: 2, repsLow: 10, repsHigh: 10 },
      { exerciseId: 'mob-side-er', sets: 2, repsLow: 12, repsHigh: 12, note: 'per side' },
      { exerciseId: 'mob-doorway-pec', sets: 2, repsLow: 1, repsHigh: 1, note: '30s holds/side' },
      { exerciseId: 'mob-hip-flexor', sets: 2, repsLow: 1, repsHigh: 1, note: '30s holds/side' },
      { exerciseId: 'dead-bug', sets: 2, repsLow: 10, repsHigh: 10, note: 'per side' },
    ],
  },
]
