// ---------- shared primitives ----------
export type ISODate = string // 'YYYY-MM-DD' in local time

export type TabId = 'today' | 'food' | 'trends' | 'train' | 'settings'

export interface MacroSet {
  kcal: number
  protein: number // g
  fat: number // g
  carbs: number // g
  fiber: number // g
}

// ---------- settings ----------
export interface Profile {
  sex: 'male' | 'female'
  birthYear: number
  heightIn: number
  startWeightLb: number
  startDate: ISODate
}

export interface GoalSettings {
  rateLbPerWeek: number // negative = loss (default -1)
  targetWeightLb?: number
  targetBodyFatPct?: number
}

export interface EnergySettings {
  trendAlpha: number // EWMA smoothing for trend weight (default 0.1)
  windowMinDays: number // 14
  windowMaxDays: number // 28
  activityFactor: number // multiplier on Mifflin BMR for the prior (default 1.45)
  kcalPerLb: number // 3500 (approximation, documented)
}

export interface MacroSettings {
  proteinMode: 'fixed' | 'perLb'
  proteinG: number // used when fixed (default 160)
  proteinPerLb: number // used when perLb (default 1.0)
  fatFloorPerLb: number // default 0.35
  fiberG: number // default 30
}

export interface Settings {
  profile: Profile
  goal: GoalSettings
  energy: EnergySettings
  macros: MacroSettings
  mealSlots: string[]
}

// ---------- logging ----------
export interface WeightEntry {
  date: ISODate
  weightLb: number
  loggedAt: number
}

export type FoodSource = 'usda' | 'off' | 'custom' | 'recipe' | 'quick'

export interface FoodLogEntry extends MacroSet {
  id: string
  date: ISODate
  slot: string
  name: string
  source: FoodSource
  refId?: string // usda fdcId / off barcode / customFood id / recipe id
  grams?: number
  portionDesc?: string // e.g. '1 cup (240 g)'
  loggedAt: number
}

export interface CustomFood {
  id: string
  name: string
  per: { amount: number; unit: 'g' | 'serving'; desc?: string }
  macros: MacroSet // per the amount above
  createdAt: number
}

export interface RecipeIngredient {
  name: string
  grams?: number
  desc?: string
  macros: MacroSet // total for this ingredient as used in the recipe
}

export interface Recipe {
  id: string
  name: string
  servings: number
  ingredients: RecipeIngredient[]
  createdAt: number
}

export interface Favorite {
  key: string // `${source}:${refId}` (or custom id)
  source: FoodSource
  refId?: string
  name: string
  defaultGrams?: number
  portionDesc?: string
  lastMacros?: MacroSet // snapshot for one-tap relog
  addedAt: number
}

// ---------- bundled food database (USDA subset) ----------
export interface DbPortion {
  desc: string
  grams: number
}

export interface DbFood {
  id: string // FDC id as string
  name: string
  cat?: string // category
  staple?: boolean // curated halal/budget staple — boosted in search
  per100g: MacroSet
  portions?: DbPortion[]
}

// ---------- adaptive energy ----------
export interface TrendPoint {
  date: ISODate
  raw?: number
  trend: number
}

export interface TdeeEstimate {
  date: ISODate
  tdee: number // final blended estimate
  empirical?: number // window-based estimate, when computable
  prior: number // Mifflin BMR x activity factor
  blendWeight: number // 0..1 weight given to the empirical estimate
  windowDays: number
  intakeDaysUsed: number
  meanIntake?: number
  trendDeltaLb?: number // trend-weight change across the window span
  spanDays?: number
  confidence: 'low' | 'medium' | 'high'
}

export interface CheckIn {
  date: ISODate
  tdee: TdeeEstimate
  targetKcal: number
  prevTargetKcal?: number
  macroTargets: MacroSet
  rationale: string // human-readable "why" for the weekly update
}

// ---------- workouts ----------
export interface SetEntry {
  weight: number
  reps: number
  done: boolean
}

export interface ExerciseLog {
  exerciseId: string
  name: string
  sets: SetEntry[]
  notes?: string
}

export interface WorkoutSession {
  id: string
  date: ISODate
  name: string
  programDayId?: string
  startedAt: number
  endedAt?: number
  entries: ExerciseLog[]
  notes?: string
}

export interface Exercise {
  id: string
  name: string
  equipment?: string
  cues?: string
  isMobility?: boolean
  progression?: { minReps: number; maxReps: number; incrementLb: number }
}

export interface ProgramBlock {
  exerciseId: string
  sets: number
  repsLow: number
  repsHigh: number
  note?: string
}

export interface ProgramDay {
  id: string
  name: string
  blocks: ProgramBlock[]
}

// ---------- export / import ----------
export interface ExportBundle {
  app: 'furnace'
  schema: 1
  exportedAt: string
  settings: Settings | null
  weights: WeightEntry[]
  foodLog: FoodLogEntry[]
  customFoods: CustomFood[]
  recipes: Recipe[]
  favorites: Favorite[]
  checkIns: CheckIn[]
  workouts: WorkoutSession[]
  exercises: Exercise[]
  programDays: ProgramDay[]
}
