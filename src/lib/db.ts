import { openDB, type IDBPDatabase } from 'idb'
import type {
  CheckIn, CustomFood, Exercise, ExportBundle, Favorite, FoodLogEntry, ISODate,
  ProgramDay, Recipe, Settings, WeightEntry, WorkoutSession,
} from './types'

const DB_NAME = 'furnace-db'
const DB_VERSION = 1

const STORES = [
  'settings', 'weights', 'foodLog', 'customFoods', 'recipes',
  'favorites', 'checkIns', 'workouts', 'exercises', 'programDays',
] as const

let dbPromise: Promise<IDBPDatabase> | null = null

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore('settings')
        db.createObjectStore('weights', { keyPath: 'date' })
        const fl = db.createObjectStore('foodLog', { keyPath: 'id' })
        fl.createIndex('by-date', 'date')
        db.createObjectStore('customFoods', { keyPath: 'id' })
        db.createObjectStore('recipes', { keyPath: 'id' })
        db.createObjectStore('favorites', { keyPath: 'key' })
        db.createObjectStore('checkIns', { keyPath: 'date' })
        const w = db.createObjectStore('workouts', { keyPath: 'id' })
        w.createIndex('by-date', 'date')
        db.createObjectStore('exercises', { keyPath: 'id' })
        db.createObjectStore('programDays', { keyPath: 'id' })
      },
    })
  }
  return dbPromise
}

// ---------- change notification (drives useDbData in hooks.ts) ----------
type Listener = () => void
const listeners = new Set<Listener>()

export function onDbChange(fn: Listener): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function notifyDbChange(): void {
  listeners.forEach((f) => f())
}

// ---------- settings ----------
export async function getSettings(): Promise<Settings | null> {
  const db = await getDB()
  return (await db.get('settings', 'singleton')) ?? null
}

export async function saveSettings(s: Settings): Promise<void> {
  const db = await getDB()
  await db.put('settings', s, 'singleton')
  notifyDbChange()
}

// ---------- weights ----------
export async function putWeight(e: WeightEntry): Promise<void> {
  const db = await getDB()
  await db.put('weights', e)
  notifyDbChange()
}

export async function deleteWeight(date: ISODate): Promise<void> {
  const db = await getDB()
  await db.delete('weights', date)
  notifyDbChange()
}

export async function getWeights(): Promise<WeightEntry[]> {
  const db = await getDB()
  const all: WeightEntry[] = await db.getAll('weights')
  return all.sort((a, b) => (a.date < b.date ? -1 : 1))
}

// ---------- food log ----------
export async function addFoodLog(e: FoodLogEntry): Promise<void> {
  const db = await getDB()
  await db.put('foodLog', e)
  notifyDbChange()
}

export async function deleteFoodLog(id: string): Promise<void> {
  const db = await getDB()
  await db.delete('foodLog', id)
  notifyDbChange()
}

export async function getFoodLogByDate(date: ISODate): Promise<FoodLogEntry[]> {
  const db = await getDB()
  const rows: FoodLogEntry[] = await db.getAllFromIndex('foodLog', 'by-date', date)
  return rows.sort((a, b) => a.loggedAt - b.loggedAt)
}

export async function getFoodLogRange(from: ISODate, to: ISODate): Promise<FoodLogEntry[]> {
  const db = await getDB()
  return db.getAllFromIndex('foodLog', 'by-date', IDBKeyRange.bound(from, to))
}

/** Most recent distinct foods (by source+refId+name), newest first. */
export async function getRecentFoods(limit = 20): Promise<FoodLogEntry[]> {
  const db = await getDB()
  const all: FoodLogEntry[] = await db.getAll('foodLog')
  all.sort((a, b) => b.loggedAt - a.loggedAt)
  const seen = new Set<string>()
  const out: FoodLogEntry[] = []
  for (const e of all) {
    const key = `${e.source}:${e.refId ?? ''}:${e.name}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(e)
    if (out.length >= limit) break
  }
  return out
}

// ---------- custom foods / recipes / favorites ----------
export async function putCustomFood(f: CustomFood): Promise<void> {
  const db = await getDB(); await db.put('customFoods', f); notifyDbChange()
}
export async function deleteCustomFood(id: string): Promise<void> {
  const db = await getDB(); await db.delete('customFoods', id); notifyDbChange()
}
export async function getCustomFoods(): Promise<CustomFood[]> {
  const db = await getDB(); return db.getAll('customFoods')
}

export async function putRecipe(r: Recipe): Promise<void> {
  const db = await getDB(); await db.put('recipes', r); notifyDbChange()
}
export async function deleteRecipe(id: string): Promise<void> {
  const db = await getDB(); await db.delete('recipes', id); notifyDbChange()
}
export async function getRecipes(): Promise<Recipe[]> {
  const db = await getDB(); return db.getAll('recipes')
}

export async function putFavorite(f: Favorite): Promise<void> {
  const db = await getDB(); await db.put('favorites', f); notifyDbChange()
}
export async function deleteFavorite(key: string): Promise<void> {
  const db = await getDB(); await db.delete('favorites', key); notifyDbChange()
}
export async function getFavorites(): Promise<Favorite[]> {
  const db = await getDB()
  const all: Favorite[] = await db.getAll('favorites')
  return all.sort((a, b) => b.addedAt - a.addedAt)
}

// ---------- check-ins ----------
export async function putCheckIn(c: CheckIn): Promise<void> {
  const db = await getDB(); await db.put('checkIns', c); notifyDbChange()
}
export async function getCheckIns(): Promise<CheckIn[]> {
  const db = await getDB()
  const all: CheckIn[] = await db.getAll('checkIns')
  return all.sort((a, b) => (a.date < b.date ? -1 : 1))
}
export async function getLatestCheckIn(): Promise<CheckIn | null> {
  const all = await getCheckIns()
  return all.length ? all[all.length - 1] : null
}

// ---------- workouts / exercises / program ----------
export async function putWorkout(w: WorkoutSession): Promise<void> {
  const db = await getDB(); await db.put('workouts', w); notifyDbChange()
}
export async function deleteWorkout(id: string): Promise<void> {
  const db = await getDB(); await db.delete('workouts', id); notifyDbChange()
}
export async function getWorkouts(): Promise<WorkoutSession[]> {
  const db = await getDB()
  const all: WorkoutSession[] = await db.getAll('workouts')
  return all.sort((a, b) => b.startedAt - a.startedAt)
}

export async function putExercises(list: Exercise[]): Promise<void> {
  const db = await getDB()
  const tx = db.transaction('exercises', 'readwrite')
  for (const e of list) await tx.store.put(e)
  await tx.done
  notifyDbChange()
}
export async function getExercises(): Promise<Exercise[]> {
  const db = await getDB(); return db.getAll('exercises')
}

export async function putProgramDays(list: ProgramDay[]): Promise<void> {
  const db = await getDB()
  const tx = db.transaction('programDays', 'readwrite')
  for (const d of list) await tx.store.put(d)
  await tx.done
  notifyDbChange()
}
export async function getProgramDays(): Promise<ProgramDay[]> {
  const db = await getDB()
  const all: ProgramDay[] = await db.getAll('programDays')
  return all.sort((a, b) => (a.id < b.id ? -1 : 1))
}

// ---------- export / import ----------
export async function exportAll(): Promise<ExportBundle> {
  const db = await getDB()
  return {
    app: 'furnace',
    schema: 1,
    exportedAt: new Date().toISOString(),
    settings: (await db.get('settings', 'singleton')) ?? null,
    weights: await db.getAll('weights'),
    foodLog: await db.getAll('foodLog'),
    customFoods: await db.getAll('customFoods'),
    recipes: await db.getAll('recipes'),
    favorites: await db.getAll('favorites'),
    checkIns: await db.getAll('checkIns'),
    workouts: await db.getAll('workouts'),
    exercises: await db.getAll('exercises'),
    programDays: await db.getAll('programDays'),
  }
}

/**
 * Full-reset semantics also cover feature caches outside IndexedDB
 * (e.g. the Train module's in-progress-session draft) — anything the app
 * stores under the 'furnace-' localStorage namespace goes too.
 */
function clearLocalCaches(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('furnace-')) localStorage.removeItem(key)
    }
  } catch {
    // localStorage unavailable (private mode edge cases) — nothing to clear
  }
}

/** Wipes every store, then writes the bundle. Caller confirms with the user first. */
export async function importAll(b: ExportBundle): Promise<void> {
  clearLocalCaches()
  const db = await getDB()
  const tx = db.transaction([...STORES], 'readwrite')
  for (const s of STORES) await tx.objectStore(s).clear()
  if (b.settings) await tx.objectStore('settings').put(b.settings, 'singleton')
  for (const x of b.weights ?? []) await tx.objectStore('weights').put(x)
  for (const x of b.foodLog ?? []) await tx.objectStore('foodLog').put(x)
  for (const x of b.customFoods ?? []) await tx.objectStore('customFoods').put(x)
  for (const x of b.recipes ?? []) await tx.objectStore('recipes').put(x)
  for (const x of b.favorites ?? []) await tx.objectStore('favorites').put(x)
  for (const x of b.checkIns ?? []) await tx.objectStore('checkIns').put(x)
  for (const x of b.workouts ?? []) await tx.objectStore('workouts').put(x)
  for (const x of b.exercises ?? []) await tx.objectStore('exercises').put(x)
  for (const x of b.programDays ?? []) await tx.objectStore('programDays').put(x)
  await tx.done
  notifyDbChange()
}

export async function wipeAll(): Promise<void> {
  clearLocalCaches()
  const db = await getDB()
  const tx = db.transaction([...STORES], 'readwrite')
  for (const s of STORES) await tx.objectStore(s).clear()
  await tx.done
  notifyDbChange()
}
