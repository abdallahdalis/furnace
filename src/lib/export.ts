import { exportAll, importAll } from './db'
import type { ExportBundle } from './types'
import { todayISO } from './util'

export async function buildExport(): Promise<ExportBundle> {
  return exportAll()
}

/**
 * Export as a JSON file. On iOS (installed PWA) the share sheet is the
 * reliable path (save to Files / AirDrop to the Mac); elsewhere a plain
 * download works.
 */
export async function exportToFile(): Promise<'shared' | 'downloaded'> {
  const bundle = await buildExport()
  const json = JSON.stringify(bundle, null, 2)
  const filename = `furnace-backup-${todayISO()}.json`
  const file = new File([json], filename, { type: 'application/json' })

  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Furnace backup' })
      return 'shared'
    } catch {
      // fall through to download (user cancelled or share failed)
    }
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

export interface ImportPreview {
  bundle: ExportBundle
  counts: Record<string, number>
}

/**
 * Structural check on imported settings — a malformed settings object would
 * otherwise brick every page (including the Settings page needed to recover).
 */
function assertValidSettings(s: unknown): void {
  const fail = () => { throw new Error('Backup settings are malformed — the file may be corrupted or hand-edited.') }
  if (!s || typeof s !== 'object') fail()
  const x = s as Record<string, any>
  const p = x.profile, g = x.goal, e = x.energy, m = x.macros
  if (!p || (p.sex !== 'male' && p.sex !== 'female')) fail()
  for (const k of ['birthYear', 'heightIn', 'startWeightLb']) if (typeof p[k] !== 'number' || !Number.isFinite(p[k])) fail()
  if (typeof p.startDate !== 'string') fail()
  if (!g || typeof g.rateLbPerWeek !== 'number') fail()
  if (!e) fail()
  for (const k of ['trendAlpha', 'windowMinDays', 'windowMaxDays', 'activityFactor', 'kcalPerLb']) {
    if (typeof e[k] !== 'number' || !Number.isFinite(e[k])) fail()
  }
  if (!m || (m.proteinMode !== 'fixed' && m.proteinMode !== 'perLb')) fail()
  for (const k of ['proteinG', 'proteinPerLb', 'fatFloorPerLb', 'fiberG']) {
    if (typeof m[k] !== 'number' || !Number.isFinite(m[k])) fail()
  }
  if (!Array.isArray(x.mealSlots) || x.mealSlots.length === 0 || !x.mealSlots.every((v: unknown) => typeof v === 'string')) fail()
}

/** Validates a parsed backup. Throws with a readable message when invalid. */
export function validateBundle(data: unknown): ImportPreview {
  if (!data || typeof data !== 'object') throw new Error('Not a JSON object.')
  const b = data as Partial<ExportBundle>
  if (b.app !== 'furnace') throw new Error('Not a Furnace backup file.')
  if (b.schema !== 1) throw new Error(`Unsupported schema version: ${String(b.schema)}`)
  if (b.settings !== undefined && b.settings !== null) assertValidSettings(b.settings)
  const arrays = [
    'weights', 'foodLog', 'customFoods', 'recipes', 'favorites',
    'checkIns', 'workouts', 'exercises', 'programDays',
  ] as const
  const counts: Record<string, number> = {}
  for (const key of arrays) {
    const v = b[key]
    if (v !== undefined && !Array.isArray(v)) throw new Error(`Field "${key}" is not an array.`)
    counts[key] = Array.isArray(v) ? v.length : 0
  }
  return { bundle: { ...b, app: 'furnace', schema: 1 } as ExportBundle, counts }
}

/** Replaces ALL current data with the bundle. Caller must confirm with the user. */
export async function applyImport(bundle: ExportBundle): Promise<void> {
  await importAll(bundle)
}
