import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PageProps } from '../../App'
import { Card, Empty, Field, NumInput, Seg, Sheet, Stepper } from '../../components/ui'
import { ensureWeeklyCheckIn, forceCheckIn } from '../../lib/coach'
import { getSettings, saveSettings, wipeAll } from '../../lib/db'
import { loadDemoData } from '../../lib/demo'
import { exportToFile, applyImport, validateBundle, type ImportPreview } from '../../lib/export'
import { useSettings } from '../../lib/hooks'
import { seedIfEmpty } from '../../lib/profile'
import type { Settings } from '../../lib/types'
import { clamp, fmtInt, fmtSigned } from '../../lib/util'

const APP_VERSION = '0.1.0'
const WIPE_WORD = 'ERASE'

// ---------------------------------------------------------------------------
// Small local helpers (settings module only — shared UI stays in components/)
// ---------------------------------------------------------------------------

/**
 * Per-card staged edits. `draft` starts as a copy of `slice` (a plain object
 * derived from settings). Edits stay local until the card's Save runs.
 * If the underlying settings change externally (import / demo / wipe) while
 * the card is clean, the draft re-syncs; in-progress edits are never clobbered.
 */
function useCardDraft<T extends object>(slice: T) {
  const sliceJson = JSON.stringify(slice)
  const [draft, setDraft] = useState<T>(slice)
  const [baseline, setBaseline] = useState(sliceJson)
  const dirty = JSON.stringify(draft) !== baseline
  useEffect(() => {
    if (sliceJson !== baseline && !dirty) {
      setDraft(slice)
      setBaseline(sliceJson)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sliceJson])
  return {
    draft,
    set: (patch: Partial<T>) => setDraft((d) => ({ ...d, ...patch })),
    dirty,
    markSaved: () => setBaseline(JSON.stringify(draft)),
  }
}

/** Merge a change into the freshest settings in the db, then persist. */
async function persistSettings(fallback: Settings, mutate: (s: Settings) => void): Promise<void> {
  const cur = (await getSettings()) ?? fallback
  const next = structuredClone(cur)
  mutate(next)
  await saveSettings(next)
}

function Note({ children }: { children: ReactNode }) {
  return <p className="small faint" style={{ margin: '-6px 0 12px' }}>{children}</p>
}

function SaveRow({ dirty, valid, saving, status, onSave }: {
  dirty: boolean
  valid: boolean
  saving: boolean
  status: ReactNode
  onSave: () => void
}) {
  return (
    <div className="row-between" style={{ marginTop: 2 }}>
      <span className="small dim" style={{ flex: 1, minWidth: 0 }} aria-live="polite">
        {status ?? (dirty && !valid ? 'Fix the highlighted values to save.' : dirty ? 'Unsaved changes' : '')}
      </span>
      <button className="btn primary" disabled={!dirty || !valid || saving} onClick={onSave}>
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
  )
}

function recalcStatus(targetKcal: number): ReactNode {
  return (
    <>Target recalculated: <span className="mono">{fmtInt(targetKcal)}</span> kcal</>
  )
}

const isNum = (v: number | ''): v is number => v !== ''
const inRange = (v: number | '', lo: number, hi: number) => isNum(v) && v >= lo && v <= hi

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

function ProfileCard({ settings }: { settings: Settings }) {
  const p = settings.profile
  const { draft, set, dirty, markSaved } = useCardDraft<{
    sex: 'male' | 'female'
    birthYear: number | ''
    heightIn: number | ''
    startWeightLb: number | ''
  }>({ sex: p.sex, birthYear: p.birthYear, heightIn: p.heightIn, startWeightLb: p.startWeightLb })
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<ReactNode>(null)

  const thisYear = new Date().getFullYear()
  const valid =
    inRange(draft.birthYear, 1900, thisYear) &&
    inRange(draft.heightIn, 36, 90) &&
    inRange(draft.startWeightLb, 60, 700)

  async function save() {
    if (!valid) return
    setSaving(true)
    try {
      await persistSettings(settings, (s) => {
        s.profile.sex = draft.sex
        s.profile.birthYear = draft.birthYear as number
        s.profile.heightIn = draft.heightIn as number
        s.profile.startWeightLb = draft.startWeightLb as number
      })
      markSaved()
      // Profile feeds the Mifflin prior — refresh the target (clamped) so
      // Today and Trends agree immediately instead of next week.
      const c = await forceCheckIn(undefined, { respectClamp: true })
      setStatus(recalcStatus(c.targetKcal))
    } catch {
      setStatus('Save failed — try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Profile">
      <Field label="Sex">
        <Seg
          options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]}
          value={draft.sex}
          onChange={(sex) => { set({ sex }); setStatus(null) }}
        />
      </Field>
      <Note>Used only for the Mifflin-St Jeor formula that seeds your expenditure estimate.</Note>
      <div className="grid-2">
        <Field label="Birth year">
          <NumInput value={draft.birthYear} min={1900} max={thisYear} placeholder="1995"
            onChange={(birthYear) => { set({ birthYear }); setStatus(null) }} />
        </Field>
        <Field label="Height (in)">
          <NumInput value={draft.heightIn} min={36} max={90} placeholder="70"
            onChange={(heightIn) => { set({ heightIn }); setStatus(null) }} />
        </Field>
      </div>
      <Field label="Start weight (lb)">
        <NumInput value={draft.startWeightLb} min={60} max={700} step={0.1} placeholder="175"
          onChange={(startWeightLb) => { set({ startWeightLb }); setStatus(null) }} />
      </Field>
      <Note>Fallback weight until you log weigh-ins — the trend takes over from there.</Note>
      <SaveRow dirty={dirty} valid={valid} saving={saving} status={status} onSave={save} />
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Goal
// ---------------------------------------------------------------------------

function GoalCard({ settings }: { settings: Settings }) {
  const g = settings.goal
  const { draft, set, dirty, markSaved } = useCardDraft<{
    rateLbPerWeek: number
    targetWeightLb: number | ''
    targetBodyFatPct: number | ''
  }>({
    rateLbPerWeek: g.rateLbPerWeek,
    targetWeightLb: g.targetWeightLb ?? '',
    targetBodyFatPct: g.targetBodyFatPct ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<ReactNode>(null)

  const valid =
    draft.rateLbPerWeek >= -2 && draft.rateLbPerWeek <= 1 &&
    (draft.targetWeightLb === '' || inRange(draft.targetWeightLb, 60, 700)) &&
    (draft.targetBodyFatPct === '' || inRange(draft.targetBodyFatPct, 3, 60))

  async function save() {
    if (!valid) return
    setSaving(true)
    try {
      await persistSettings(settings, (s) => {
        s.goal.rateLbPerWeek = draft.rateLbPerWeek
        s.goal.targetWeightLb = draft.targetWeightLb === '' ? undefined : draft.targetWeightLb
        s.goal.targetBodyFatPct = draft.targetBodyFatPct === '' ? undefined : draft.targetBodyFatPct
      })
      markSaved()
      const c = await forceCheckIn()
      setStatus(recalcStatus(c.targetKcal))
    } catch {
      setStatus('Save failed — try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Goal">
      <Field label="Rate (lb / week)">
        <Stepper
          value={draft.rateLbPerWeek}
          step={0.25}
          min={-2}
          format={(v) => fmtSigned(v, 2)}
          onChange={(v) => { set({ rateLbPerWeek: Math.min(1, v) }); setStatus(null) }}
        />
      </Field>
      <Note>
        Negative = fat loss. You're set up for a recomp cut — the app will not program a
        simultaneous bulk.
      </Note>
      <div className="grid-2">
        <Field label="Target weight (lb)">
          <NumInput value={draft.targetWeightLb} min={60} max={700} step={0.1} placeholder="—"
            onChange={(targetWeightLb) => { set({ targetWeightLb }); setStatus(null) }} />
        </Field>
        <Field label="Target body fat (%)">
          <NumInput value={draft.targetBodyFatPct} min={3} max={60} step={0.5} placeholder="—"
            onChange={(targetBodyFatPct) => { set({ targetBodyFatPct }); setStatus(null) }} />
        </Field>
      </div>
      <Note>Goalposts for display only — they never change your calorie target.</Note>
      <SaveRow dirty={dirty} valid={valid} saving={saving} status={status} onSave={save} />
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Macros
// ---------------------------------------------------------------------------

function MacrosCard({ settings }: { settings: Settings }) {
  const m = settings.macros
  const { draft, set, dirty, markSaved } = useCardDraft<{
    proteinMode: 'fixed' | 'perLb'
    proteinG: number | ''
    proteinPerLb: number | ''
    fatFloorPerLb: number
    fiberG: number | ''
  }>({
    proteinMode: m.proteinMode,
    proteinG: m.proteinG,
    proteinPerLb: m.proteinPerLb,
    fatFloorPerLb: m.fatFloorPerLb,
    fiberG: m.fiberG,
  })
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<ReactNode>(null)

  const valid =
    (draft.proteinMode === 'fixed' ? inRange(draft.proteinG, 30, 400) : inRange(draft.proteinPerLb, 0.3, 2)) &&
    draft.fatFloorPerLb >= 0.2 && draft.fatFloorPerLb <= 0.8 &&
    inRange(draft.fiberG, 0, 150)

  async function save() {
    if (!valid) return
    setSaving(true)
    try {
      await persistSettings(settings, (s) => {
        s.macros.proteinMode = draft.proteinMode
        // A cleared input for the inactive mode keeps its previous value.
        s.macros.proteinG = isNum(draft.proteinG) ? draft.proteinG : s.macros.proteinG
        s.macros.proteinPerLb = isNum(draft.proteinPerLb) ? draft.proteinPerLb : s.macros.proteinPerLb
        s.macros.fatFloorPerLb = draft.fatFloorPerLb
        s.macros.fiberG = draft.fiberG as number
      })
      markSaved()
      const c = await forceCheckIn(undefined, { respectClamp: true })
      setStatus(recalcStatus(c.targetKcal))
    } catch {
      setStatus('Save failed — try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Macros">
      <Field label="Protein mode">
        <Seg
          options={[{ value: 'fixed', label: 'Fixed g' }, { value: 'perLb', label: 'g per lb' }]}
          value={draft.proteinMode}
          onChange={(proteinMode) => { set({ proteinMode }); setStatus(null) }}
        />
      </Field>
      {draft.proteinMode === 'fixed' ? (
        <Field label="Protein (g / day)">
          <NumInput value={draft.proteinG} min={30} max={400} placeholder="160"
            onChange={(proteinG) => { set({ proteinG }); setStatus(null) }} />
        </Field>
      ) : (
        <Field label="Protein (g / lb)">
          <NumInput value={draft.proteinPerLb} min={0.3} max={2} step={0.05} placeholder="1.0"
            onChange={(proteinPerLb) => { set({ proteinPerLb }); setStatus(null) }} />
        </Field>
      )}
      <Note>
        Protein is set first — the priority macro.
        {draft.proteinMode === 'perLb' && ' Scales with trend weight, so it tracks you down as you cut.'}
      </Note>
      <Field label="Fat floor (g / lb)">
        <Stepper
          value={draft.fatFloorPerLb}
          step={0.05}
          min={0.2}
          format={(v) => v.toFixed(2)}
          onChange={(v) => { set({ fatFloorPerLb: Math.min(0.8, v) }); setStatus(null) }}
        />
      </Field>
      <Note>Roughly the hormonal minimum — fat never gets budgeted below this.</Note>
      <Field label="Fiber target (g / day)">
        <NumInput value={draft.fiberG} min={0} max={150} placeholder="30"
          onChange={(fiberG) => { set({ fiberG }); setStatus(null) }} />
      </Field>
      <Note>Carbs are not set directly — they auto-fill whatever calories remain after protein and fat.</Note>
      <SaveRow dirty={dirty} valid={valid} saving={saving} status={status} onSave={save} />
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Energy engine
// ---------------------------------------------------------------------------

function EnergyCard({ settings }: { settings: Settings }) {
  const e = settings.energy
  const { draft, set, dirty, markSaved } = useCardDraft<{
    trendAlpha: number
    activityFactor: number
    windowMinDays: number | ''
    windowMaxDays: number | ''
    kcalPerLb: number | ''
  }>({
    trendAlpha: e.trendAlpha,
    activityFactor: e.activityFactor,
    windowMinDays: e.windowMinDays,
    windowMaxDays: e.windowMaxDays,
    kcalPerLb: e.kcalPerLb,
  })
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<ReactNode>(null)

  const valid =
    draft.trendAlpha >= 0.05 && draft.trendAlpha <= 0.3 &&
    draft.activityFactor >= 1.2 && draft.activityFactor <= 1.9 &&
    inRange(draft.windowMinDays, 7, 28) &&
    isNum(draft.windowMaxDays) && isNum(draft.windowMinDays) &&
    draft.windowMaxDays >= draft.windowMinDays && draft.windowMaxDays <= 56 &&
    inRange(draft.kcalPerLb, 2500, 4500)

  async function save() {
    if (!valid) return
    setSaving(true)
    try {
      await persistSettings(settings, (s) => {
        s.energy.trendAlpha = clamp(draft.trendAlpha, 0.05, 0.3)
        s.energy.activityFactor = clamp(draft.activityFactor, 1.2, 1.9)
        s.energy.windowMinDays = draft.windowMinDays as number
        s.energy.windowMaxDays = draft.windowMaxDays as number
        s.energy.kcalPerLb = draft.kcalPerLb as number
      })
      markSaved()
      const c = await forceCheckIn(undefined, { respectClamp: true })
      setStatus(recalcStatus(c.targetKcal))
    } catch {
      setStatus('Save failed — try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Energy engine">
      <Field label="Trend smoothing (alpha)">
        <Stepper
          value={draft.trendAlpha}
          step={0.01}
          min={0.05}
          format={(v) => v.toFixed(2)}
          onChange={(v) => { set({ trendAlpha: Math.min(0.3, v) }); setStatus(null) }}
        />
      </Field>
      <Note>Higher = trend weight follows the scale faster (and picks up more noise).</Note>
      <Field label="Activity factor">
        <Stepper
          value={draft.activityFactor}
          step={0.05}
          min={1.2}
          format={(v) => v.toFixed(2)}
          onChange={(v) => { set({ activityFactor: Math.min(1.9, v) }); setStatus(null) }}
        />
      </Field>
      <Note>Multiplies the formula estimate — only matters until real data takes over.</Note>
      <div className="grid-2">
        <Field label="Window min (days)">
          <NumInput value={draft.windowMinDays} min={7} max={28} placeholder="14"
            onChange={(windowMinDays) => { set({ windowMinDays }); setStatus(null) }} />
        </Field>
        <Field label="Window max (days)">
          <NumInput value={draft.windowMaxDays} min={7} max={56} placeholder="28"
            onChange={(windowMaxDays) => { set({ windowMaxDays }); setStatus(null) }} />
        </Field>
      </div>
      <Note>The expenditure estimate looks back over this window — it grows from min to max as history accrues.</Note>
      <Field label="kcal per lb">
        <NumInput value={draft.kcalPerLb} min={2500} max={4500} step={50} placeholder="3500"
          onChange={(kcalPerLb) => { set({ kcalPerLb }); setStatus(null) }} />
      </Field>
      <Note>The classic 3,500 kcal/lb figure — an approximation, not physiology. Leave it unless you know why.</Note>
      <SaveRow dirty={dirty} valid={valid} saving={saving} status={status} onSave={save} />
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Meal slots
// ---------------------------------------------------------------------------

function MealSlotsCard({ settings }: { settings: Settings }) {
  const { draft, set, dirty, markSaved } = useCardDraft<{ slots: string[] }>({
    slots: settings.mealSlots,
  })
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<ReactNode>(null)

  const trimmed = draft.slots.map((s) => s.trim())
  const valid =
    trimmed.length >= 1 &&
    trimmed.every((s) => s.length > 0) &&
    new Set(trimmed.map((s) => s.toLowerCase())).size === trimmed.length

  async function save() {
    if (!valid) return
    setSaving(true)
    try {
      await persistSettings(settings, (s) => { s.mealSlots = trimmed })
      markSaved()
      setStatus('Meal slots saved.')
    } catch {
      setStatus('Save failed — try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Meal slots">
      {draft.slots.map((slot, i) => (
        <div className="row" style={{ marginBottom: 8 }} key={i}>
          <input
            value={slot}
            placeholder="Slot name"
            aria-label={`Meal slot ${i + 1}`}
            onChange={(ev) => {
              const slots = [...draft.slots]
              slots[i] = ev.target.value
              set({ slots }); setStatus(null)
            }}
          />
          <button
            className="icon-btn"
            aria-label={`Remove ${slot || 'slot'}`}
            disabled={draft.slots.length <= 1}
            style={draft.slots.length <= 1 ? { opacity: 0.3 } : undefined}
            onClick={() => { set({ slots: draft.slots.filter((_, j) => j !== i) }); setStatus(null) }}
          >
            ✕
          </button>
        </div>
      ))}
      <button className="btn" style={{ marginBottom: 12 }} onClick={() => { set({ slots: [...draft.slots, ''] }); setStatus(null) }}>
        Add slot
      </button>
      <Note>
        At least one slot, no duplicates. Renames apply to new logs — past entries keep the
        slot they were logged under.
      </Note>
      <SaveRow dirty={dirty} valid={valid} saving={saving} status={status} onSave={save} />
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Data management
// ---------------------------------------------------------------------------

const STORE_LABELS: [string, string][] = [
  ['weights', 'Weigh-ins'],
  ['foodLog', 'Food log entries'],
  ['customFoods', 'Custom foods'],
  ['recipes', 'Recipes'],
  ['favorites', 'Favorites'],
  ['checkIns', 'Check-ins'],
  ['workouts', 'Workouts'],
  ['exercises', 'Exercises'],
  ['programDays', 'Program days'],
]

function DataCard() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<ReactNode>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [demoOpen, setDemoOpen] = useState(false)
  const [wipeOpen, setWipeOpen] = useState(false)
  const [wipeText, setWipeText] = useState('')

  async function onExport() {
    setBusy(true); setStatus(null); setImportError(null)
    try {
      const how = await exportToFile()
      setStatus(how === 'shared' ? 'Backup sent to the share sheet.' : 'Backup downloaded as a JSON file.')
    } catch {
      setStatus('Export failed — try again.')
    } finally {
      setBusy(false)
    }
  }

  async function onImportFile(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]
    ev.target.value = '' // allow re-picking the same file
    if (!file) return
    setImportError(null); setStatus(null)
    try {
      const parsed: unknown = JSON.parse(await file.text())
      setPreview(validateBundle(parsed))
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not read that file.')
    }
  }

  async function confirmImport() {
    if (!preview) return
    setBusy(true)
    try {
      await applyImport(preview.bundle)
      await seedIfEmpty() // backups without settings still leave a usable app
      await ensureWeeklyCheckIn()
      setPreview(null)
      setStatus('Import complete — all data replaced.')
    } catch {
      setImportError('Import failed. Your data may be incomplete — restore from a backup.')
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }

  async function confirmDemo() {
    setBusy(true)
    try {
      await loadDemoData()
      await forceCheckIn()
      setDemoOpen(false)
      setStatus('Demo data loaded — 5 weeks of sample history.')
    } catch {
      setStatus('Loading demo data failed.')
      setDemoOpen(false)
    } finally {
      setBusy(false)
    }
  }

  async function confirmWipe() {
    if (wipeText.trim().toUpperCase() !== WIPE_WORD) return
    setBusy(true)
    try {
      await wipeAll()
      await seedIfEmpty()
      await ensureWeeklyCheckIn()
      setWipeOpen(false)
      setWipeText('')
      setStatus('Everything erased. Fresh defaults restored.')
    } catch {
      setStatus('Wipe failed — try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Data">
      <div style={{ display: 'grid', gap: 10 }}>
        <button className="btn block" disabled={busy} onClick={onExport}>Export backup</button>
        <button className="btn block" disabled={busy} onClick={() => fileRef.current?.click()}>
          Import backup
        </button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onImportFile} />
        <button className="btn block" disabled={busy} onClick={() => { setStatus(null); setDemoOpen(true) }}>
          Load demo data
        </button>
        <button className="btn danger block" disabled={busy} onClick={() => { setStatus(null); setWipeText(''); setWipeOpen(true) }}>
          Wipe everything
        </button>
      </div>
      {status && <p className="small dim" style={{ marginTop: 10 }} aria-live="polite">{status}</p>}
      {importError && <p className="small" style={{ marginTop: 10, color: 'var(--hot)' }}>{importError}</p>}
      <p className="small faint" style={{ marginTop: 10 }}>
        Backups are plain JSON — AirDrop them between iPhone and Mac. Import replaces
        everything on this device.
      </p>

      {/* ---- import preview ---- */}
      <Sheet open={preview !== null} onClose={() => setPreview(null)} title="Import backup">
        {preview && (
          <>
            <p className="small dim" style={{ marginBottom: 10 }}>
              Exported {new Date(preview.bundle.exportedAt).toLocaleString()} · settings{' '}
              {preview.bundle.settings ? 'included' : 'not included'}
            </p>
            {STORE_LABELS.map(([key, label]) => (
              <div className="row-between" style={{ padding: '6px 0' }} key={key}>
                <span className="small">{label}</span>
                <span className="mono small">{fmtInt(preview.counts[key] ?? 0)}</span>
              </div>
            ))}
            <hr className="divider" />
            <p className="small" style={{ color: 'var(--hot)', marginBottom: 12 }}>
              Importing replaces ALL current data on this device. This cannot be undone.
            </p>
            <button className="btn danger block" disabled={busy} onClick={confirmImport}>
              {busy ? 'Importing…' : 'Replace all data'}
            </button>
          </>
        )}
      </Sheet>

      {/* ---- demo confirm ---- */}
      <Sheet open={demoOpen} onClose={() => setDemoOpen(false)} title="Load demo data">
        <p className="small dim" style={{ marginBottom: 12 }}>
          Replaces ALL data with 5 weeks of sample history — weigh-ins, food logs, and
          workouts — so you can see the adaptive engine working immediately.
        </p>
        <p className="small" style={{ color: 'var(--hot)', marginBottom: 12 }}>
          Your current data will be erased. Export a backup first if you need it.
        </p>
        <button className="btn danger block" disabled={busy} onClick={confirmDemo}>
          {busy ? 'Loading…' : 'Replace all data with demo'}
        </button>
      </Sheet>

      {/* ---- wipe confirm ---- */}
      <Sheet open={wipeOpen} onClose={() => setWipeOpen(false)} title="Wipe everything">
        <p className="small dim" style={{ marginBottom: 12 }}>
          Deletes every weigh-in, food log, workout, recipe, and setting on this device,
          then restores fresh defaults. There is no undo.
        </p>
        <Field label={`Type ${WIPE_WORD} to confirm`}>
          <input
            value={wipeText}
            onChange={(ev) => setWipeText(ev.target.value)}
            placeholder={WIPE_WORD}
            autoCapitalize="characters"
            autoCorrect="off"
          />
        </Field>
        <button
          className="btn danger block"
          disabled={busy || wipeText.trim().toUpperCase() !== WIPE_WORD}
          onClick={confirmWipe}
        >
          {busy ? 'Erasing…' : 'Erase all data'}
        </button>
      </Sheet>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// About
// ---------------------------------------------------------------------------

function AboutCard() {
  return (
    <Card title="About">
      <div className="row-between" style={{ padding: '4px 0 10px' }}>
        <span className="small dim">Version</span>
        <span className="mono small">{APP_VERSION}</span>
      </div>
      <hr className="divider" style={{ margin: '0 0 10px' }} />
      <p className="small dim" style={{ marginBottom: 10 }}>
        Food data: USDA FoodData Central (public domain). Barcode lookups: Open Food
        Facts (ODbL), queried live and only when you scan.
      </p>
      <p className="small dim">
        All data stays on this device, in your browser's IndexedDB. No accounts, no
        analytics, no tracking. The Open Food Facts barcode lookup is the app's only
        network request, and it sends nothing but the barcode.
      </p>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SettingsPage(_props: PageProps) {
  const { settings } = useSettings()

  return (
    <>
      <h1 className="page-title">Settings</h1>
      {!settings ? (
        <Empty>Loading settings…</Empty>
      ) : (
        <>
          <ProfileCard settings={settings} />
          <GoalCard settings={settings} />
          <MacrosCard settings={settings} />
          <EnergyCard settings={settings} />
          <MealSlotsCard settings={settings} />
          <DataCard />
          <AboutCard />
        </>
      )}
    </>
  )
}
