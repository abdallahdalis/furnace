import { useState } from 'react'
import { Field, NumInput, Seg, Sheet } from '../../components/ui'
import { putCustomFood } from '../../lib/db'
import type { CustomFood } from '../../lib/types'
import { uid } from '../../lib/util'

/** Create/edit form for a custom food (per 100 g or per serving). */
export default function CustomFoodSheet({ food, initialName, onClose, onSaved }: {
  food: CustomFood | null // null = new
  initialName?: string
  onClose: () => void
  onSaved: (f: CustomFood) => void
}) {
  const [name, setName] = useState(food?.name ?? initialName ?? '')
  const [basis, setBasis] = useState<'g' | 'serving'>(food?.per.unit ?? 'g')
  const [servingDesc, setServingDesc] = useState(food?.per.unit === 'serving' ? (food.per.desc ?? '') : '')
  const [kcal, setKcal] = useState<number | ''>(food?.macros.kcal ?? '')
  const [protein, setProtein] = useState<number | ''>(food?.macros.protein ?? '')
  const [fat, setFat] = useState<number | ''>(food?.macros.fat ?? '')
  const [carbs, setCarbs] = useState<number | ''>(food?.macros.carbs ?? '')
  const [fiber, setFiber] = useState<number | ''>(food?.macros.fiber ?? '')
  const [busy, setBusy] = useState(false)

  const canSave = name.trim().length > 0 && kcal !== '' && kcal >= 0

  async function save() {
    if (busy || kcal === '') return
    setBusy(true)
    try {
      const f: CustomFood = {
        id: food?.id ?? uid(),
        name: name.trim(),
        per: basis === 'g'
          ? { amount: 100, unit: 'g' }
          : { amount: 1, unit: 'serving', desc: servingDesc.trim() || undefined },
        macros: {
          kcal: Math.round(kcal),
          protein: protein === '' ? 0 : protein,
          fat: fat === '' ? 0 : fat,
          carbs: carbs === '' ? 0 : carbs,
          fiber: fiber === '' ? 0 : fiber,
        },
        createdAt: food?.createdAt ?? Date.now(),
      }
      await putCustomFood(f)
      onSaved(f)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title={food ? 'Edit custom food' : 'New custom food'}>
      <Field label="Name">
        <input value={name} placeholder="e.g. Mom's lentil soup" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Nutrition basis">
        <Seg
          options={[
            { value: 'g' as const, label: 'Per 100 g' },
            { value: 'serving' as const, label: 'Per serving' },
          ]}
          value={basis}
          onChange={setBasis}
        />
      </Field>
      {basis === 'serving' && (
        <Field label="Serving description">
          <input value={servingDesc} placeholder="e.g. 1 scoop (32 g)" onChange={(e) => setServingDesc(e.target.value)} />
        </Field>
      )}
      <Field label={basis === 'g' ? 'Calories per 100 g' : 'Calories per serving'}>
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
      <button className="btn primary block" disabled={!canSave || busy} onClick={() => { void save() }} style={{ marginTop: 4, marginBottom: 8 }}>
        Save
      </button>
    </Sheet>
  )
}
