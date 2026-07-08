import { sumMacros } from '../../lib/algorithm'
import type { OffProduct } from '../../lib/offApi'
import type {
  CustomFood, DbFood, DbPortion, Favorite, FoodLogEntry, FoodSource, MacroSet, Recipe,
} from '../../lib/types'
import { round, todayISO, uid } from '../../lib/util'

export const FALLBACK_SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks']

export const ZERO_MACROS: MacroSet = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 }

/** Meal slot suggested by the current time of day, mapped onto the user's slots. */
export function defaultSlot(slots: string[], now = new Date()): string {
  const list = slots.length ? slots : FALLBACK_SLOTS
  const h = now.getHours()
  const idx = h < 11 ? 0 : h < 15 ? 1 : h < 20 ? 2 : 3
  return list[Math.min(idx, list.length - 1)]
}

/** Favorite key: source + refId, falling back to name for quick adds. */
export function favKeyFor(source: FoodSource, refId: string | undefined, name: string): string {
  return `${source}:${refId ?? name}`
}

/** Scale a per-serving MacroSet by a serving count. */
export function scaleServings(per: MacroSet, n: number): MacroSet {
  return {
    kcal: Math.round(per.kcal * n),
    protein: round(per.protein * n, 1),
    fat: round(per.fat * n, 1),
    carbs: round(per.carbs * n, 1),
    fiber: round(per.fiber * n, 1),
  }
}

/** Derive per-100g values from macros known for an arbitrary gram amount. */
export function per100FromPortion(m: MacroSet, grams: number): MacroSet {
  const f = 100 / grams
  return {
    kcal: round(m.kcal * f, 2),
    protein: round(m.protein * f, 2),
    fat: round(m.fat * f, 2),
    carbs: round(m.carbs * f, 2),
    fiber: round(m.fiber * f, 2),
  }
}

export function recipeTotal(r: Recipe): MacroSet {
  return sumMacros(r.ingredients.map((i) => i.macros))
}

export function recipePerServing(r: Recipe): MacroSet {
  const n = r.servings > 0 ? r.servings : 1
  return scaleServings(recipeTotal(r), 1 / n)
}

export function macrosOf(e: FoodLogEntry | MacroSet): MacroSet {
  return { kcal: e.kcal, protein: e.protein, fat: e.fat, carbs: e.carbs, fiber: e.fiber }
}

/** Trim a gram/serving number for display: 1, 1.5, 0.25 — no trailing zeros. */
export function fmtNum(v: number): string {
  const r = round(v, 2)
  return Number.isInteger(r) ? String(r) : String(r)
}

/** Grams of macros for display: whole under 10 shows 1dp. */
export function fmtG(v: number): string {
  const r = round(v, 1)
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

function roundQuarter(x: number): number {
  return Math.round(x * 4) / 4
}

// ---------------------------------------------------------------------------
// LogModel — everything the shared LogSheet needs, normalized from any source.
// ---------------------------------------------------------------------------

export interface LogModel {
  name: string
  source: FoodSource
  refId?: string
  mode: 'grams' | 'servings'
  // grams mode
  per100g?: MacroSet
  portions?: DbPortion[]
  initialGrams?: number
  initialPortionDesc?: string
  // servings mode
  perServing?: MacroSet
  servingDesc?: string
  initialServings?: number
  // edit affordances shown in the LogSheet footer
  custom?: CustomFood
  recipe?: Recipe
}

export interface RefSources {
  foods: DbFood[]
  customFoods: CustomFood[]
  recipes: Recipe[]
}

export function modelFromDbFood(f: DbFood, init?: { grams?: number; portionDesc?: string }): LogModel {
  return {
    name: f.name,
    source: 'usda',
    refId: f.id,
    mode: 'grams',
    per100g: f.per100g,
    portions: f.portions,
    initialGrams: init?.grams ?? 100,
    initialPortionDesc: init?.portionDesc,
  }
}

export function modelFromOff(p: OffProduct): LogModel {
  const portions: DbPortion[] = p.servingG
    ? [{ desc: p.servingDesc ? `1 serving (${p.servingDesc})` : '1 serving', grams: p.servingG }]
    : []
  return {
    name: p.brand ? `${p.name} — ${p.brand}` : p.name,
    source: 'off',
    refId: p.barcode,
    mode: 'grams',
    per100g: p.per100g,
    portions,
    initialGrams: p.servingG ?? 100,
    initialPortionDesc: portions.length ? portions[0].desc : undefined,
  }
}

export function modelFromCustom(f: CustomFood, init?: { grams?: number; servings?: number }): LogModel {
  if (f.per.unit === 'g') {
    const basis = f.per.amount > 0 ? f.per.amount : 100
    return {
      name: f.name,
      source: 'custom',
      refId: f.id,
      mode: 'grams',
      per100g: per100FromPortion(f.macros, basis),
      initialGrams: init?.grams ?? basis,
      custom: f,
    }
  }
  const amount = f.per.amount > 0 ? f.per.amount : 1
  return {
    name: f.name,
    source: 'custom',
    refId: f.id,
    mode: 'servings',
    perServing: amount === 1 ? f.macros : scaleServings(f.macros, 1 / amount),
    servingDesc: f.per.desc,
    initialServings: init?.servings ?? 1,
    custom: f,
  }
}

export function modelFromRecipe(r: Recipe, initialServings = 1): LogModel {
  return {
    name: r.name,
    source: 'recipe',
    refId: r.id,
    mode: 'servings',
    perServing: recipePerServing(r),
    initialServings,
    recipe: r,
  }
}

/** Fallback model built from denormalized macros (quick/off entries, stale refs). */
export function snapshotModel(args: {
  name: string
  source: FoodSource
  refId?: string
  macros: MacroSet
  grams?: number
  portionDesc?: string
}): LogModel {
  if (args.grams && args.grams > 0) {
    return {
      name: args.name,
      source: args.source,
      refId: args.refId,
      mode: 'grams',
      per100g: per100FromPortion(args.macros, args.grams),
      initialGrams: args.grams,
      initialPortionDesc: args.portionDesc,
    }
  }
  return {
    name: args.name,
    source: args.source,
    refId: args.refId,
    mode: 'servings',
    perServing: args.macros,
    servingDesc: args.portionDesc ?? 'portion',
    initialServings: 1,
  }
}

/** Resolve a past log entry back to a live source when possible; else snapshot. */
export function modelFromEntry(e: FoodLogEntry, ctx: RefSources): LogModel {
  if (e.source === 'usda' && e.refId) {
    const f = ctx.foods.find((x) => x.id === e.refId)
    if (f) return modelFromDbFood(f, { grams: e.grams, portionDesc: e.portionDesc })
  }
  if (e.source === 'custom' && e.refId) {
    const f = ctx.customFoods.find((x) => x.id === e.refId)
    if (f) {
      if (f.per.unit === 'g') return modelFromCustom(f, { grams: e.grams })
      const m = modelFromCustom(f)
      const perKcal = m.perServing?.kcal ?? 0
      const servings = perKcal > 0 ? Math.max(0.25, roundQuarter(e.kcal / perKcal)) : 1
      return { ...m, initialServings: servings }
    }
  }
  if (e.source === 'recipe' && e.refId) {
    const r = ctx.recipes.find((x) => x.id === e.refId)
    if (r) {
      const perKcal = recipePerServing(r).kcal
      const servings = perKcal > 0 ? Math.max(0.25, roundQuarter(e.kcal / perKcal)) : 1
      return modelFromRecipe(r, servings)
    }
  }
  return snapshotModel({
    name: e.name, source: e.source, refId: e.refId,
    macros: macrosOf(e), grams: e.grams, portionDesc: e.portionDesc,
  })
}

export function modelFromFavorite(fav: Favorite, ctx: RefSources): LogModel {
  if (fav.source === 'usda' && fav.refId) {
    const f = ctx.foods.find((x) => x.id === fav.refId)
    if (f) return modelFromDbFood(f, { grams: fav.defaultGrams, portionDesc: fav.portionDesc })
  }
  if (fav.source === 'custom' && fav.refId) {
    const f = ctx.customFoods.find((x) => x.id === fav.refId)
    if (f) return modelFromCustom(f, { grams: fav.defaultGrams })
  }
  if (fav.source === 'recipe' && fav.refId) {
    const r = ctx.recipes.find((x) => x.id === fav.refId)
    if (r) return modelFromRecipe(r)
  }
  return snapshotModel({
    name: fav.name, source: fav.source, refId: fav.refId,
    macros: fav.lastMacros ?? ZERO_MACROS, grams: fav.defaultGrams, portionDesc: fav.portionDesc,
  })
}

// ---------------------------------------------------------------------------
// Entry construction
// ---------------------------------------------------------------------------

export function buildEntry(args: {
  name: string
  source: FoodSource
  refId?: string
  macros: MacroSet
  slot: string
  grams?: number
  portionDesc?: string
}): FoodLogEntry {
  // Sanitize at the single chokepoint every log path funnels through:
  // negative macros (typo'd minus signs) must never reach the daily math.
  const m = args.macros
  return {
    kcal: Math.max(0, m.kcal || 0),
    protein: Math.max(0, m.protein || 0),
    fat: Math.max(0, m.fat || 0),
    carbs: Math.max(0, m.carbs || 0),
    fiber: Math.max(0, m.fiber || 0),
    id: uid(),
    date: todayISO(),
    slot: args.slot,
    name: args.name,
    source: args.source,
    refId: args.refId,
    grams: args.grams,
    portionDesc: args.portionDesc,
    loggedAt: Date.now(),
  }
}
