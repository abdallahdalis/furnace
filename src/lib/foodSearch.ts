import type { DbFood, MacroSet } from './types'

let cache: DbFood[] | null = null
let loadError = false

/**
 * Loads the bundled USDA subset. On failure returns [] and sets dbLoadFailed,
 * but does NOT cache the failure — the next call retries the fetch.
 */
export async function loadFoodDb(): Promise<DbFood[]> {
  if (cache) return cache
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/foods.json`)
    if (!res.ok) throw new Error(String(res.status))
    cache = (await res.json()) as DbFood[]
    loadError = false
    return cache
  } catch {
    loadError = true
    return []
  }
}

export function dbLoadFailed(): boolean {
  return loadError
}

/**
 * Token-prefix search with word-boundary scoring. Curated staples float up;
 * shorter (more generic) names beat long specific ones at equal relevance.
 */
export function searchFoods(foods: DbFood[], query: string, limit = 30): DbFood[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const terms = q.split(/\s+/)
  const scored: { f: DbFood; s: number }[] = []
  for (const f of foods) {
    const name = f.name.toLowerCase()
    let s = 0
    let ok = true
    for (const t of terms) {
      const idx = name.indexOf(t)
      if (idx === -1) { ok = false; break }
      if (idx === 0) s += 30
      else if (/[^a-z0-9]/.test(name[idx - 1])) s += 20
      else s += 8
    }
    if (!ok) continue
    if (f.staple) s += 25
    s -= Math.min(20, name.length / 8)
    scored.push({ f, s })
  }
  scored.sort((a, b) => b.s - a.s)
  return scored.slice(0, limit).map((x) => x.f)
}

export function macrosForGrams(per100g: MacroSet, grams: number): MacroSet {
  const f = grams / 100
  return {
    kcal: Math.round(per100g.kcal * f),
    protein: Math.round(per100g.protein * f * 10) / 10,
    fat: Math.round(per100g.fat * f * 10) / 10,
    carbs: Math.round(per100g.carbs * f * 10) / 10,
    fiber: Math.round(per100g.fiber * f * 10) / 10,
  }
}
