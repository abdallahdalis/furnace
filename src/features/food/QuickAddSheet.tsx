import { useState } from 'react'
import { Field, NumInput, Seg, Sheet } from '../../components/ui'
import { addFoodLog } from '../../lib/db'
import type { FoodLogEntry } from '../../lib/types'
import { buildEntry, defaultSlot } from './helpers'

/** Raw-macro quick add — one tap from page load, source 'quick'. */
export default function QuickAddSheet({ initialName, slots, onClose, onLogged }: {
  initialName?: string
  slots: string[]
  onClose: () => void
  onLogged: (e: FoodLogEntry) => void
}) {
  const [name, setName] = useState(initialName ?? '')
  const [kcal, setKcal] = useState<number | ''>('')
  const [protein, setProtein] = useState<number | ''>('')
  const [fat, setFat] = useState<number | ''>('')
  const [carbs, setCarbs] = useState<number | ''>('')
  const [fiber, setFiber] = useState<number | ''>('')
  const [slot, setSlot] = useState(() => defaultSlot(slots))
  const [busy, setBusy] = useState(false)

  const canLog = kcal !== '' && kcal >= 0

  async function log() {
    if (busy || kcal === '') return
    setBusy(true)
    try {
      const entry = buildEntry({
        name: name.trim() || 'Quick add',
        source: 'quick',
        macros: {
          kcal: Math.round(kcal),
          protein: protein === '' ? 0 : protein,
          fat: fat === '' ? 0 : fat,
          carbs: carbs === '' ? 0 : carbs,
          fiber: fiber === '' ? 0 : fiber,
        },
        slot,
      })
      await addFoodLog(entry)
      onLogged(entry)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title="Quick add">
      <Field label="Name (optional)">
        <input value={name} placeholder="Quick add" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Calories (kcal)">
        <NumInput value={kcal} min={0} step={10} placeholder="0" onChange={setKcal} />
      </Field>
      <div className="grid-2">
        <Field label="Protein (g)">
          <NumInput value={protein} min={0} step={1} placeholder="0" onChange={setProtein} />
        </Field>
        <Field label="Fat (g)">
          <NumInput value={fat} min={0} step={1} placeholder="0" onChange={setFat} />
        </Field>
        <Field label="Carbs (g)">
          <NumInput value={carbs} min={0} step={1} placeholder="0" onChange={setCarbs} />
        </Field>
        <Field label="Fiber (g)">
          <NumInput value={fiber} min={0} step={1} placeholder="0" onChange={setFiber} />
        </Field>
      </div>
      <Field label="Meal">
        <Seg options={slots.map((s) => ({ value: s, label: s }))} value={slot} onChange={setSlot} />
      </Field>
      <button className="btn primary block" disabled={!canLog || busy} onClick={() => { void log() }} style={{ marginTop: 4, marginBottom: 8 }}>
        Log
      </button>
    </Sheet>
  )
}
