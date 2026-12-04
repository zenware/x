/* NutriBudget v1 — Client-Side HiGHS WASM LP Nutrition & Cuisine-Week Planner
 * Main pass: minimize food cost subject to nutrient floors/ceilings and food-group
 * minimums. Diet pattern, food dislikes, and cuisine strategy change the eligible set;
 * allergens only remove foods. A feasible restricted cost can therefore never be lower
 * than the unrestricted cost. If food-only targets cannot be met, a labelled
 * minimum-shortfall fallback runs and the allergen premium is reported as n/a.
 */

const STORAGE_KEYS = {
  prefs: 'nutribudget_v1_prefs',
  prices: 'nutribudget_v1_prices',
  checked: 'nutribudget_v1_checked',
};

const NUTRIENT_META = [
  { key: 'protein_g', label: 'Protein', unit: 'g', dir: 'min', layer: 'Macro' },
  { key: 'fiber_g', label: 'Fibre (natural)', unit: 'g', dir: 'min', layer: 'Macro' },
  { key: 'sat_fat_pct', label: 'Saturated Fat', unit: '% kcal', dir: 'max', targetKey: 'sat_fat_pct_max', layer: 'Macro' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg', dir: 'max', targetKey: 'sodium_mg_max', layer: 'Electrolyte' },
  { key: 'potassium_mg', label: 'Potassium', unit: 'mg', dir: 'min', layer: 'Electrolyte' },
  { key: 'vitD_iu', label: 'Vitamin D', unit: 'IU', dir: 'min', layer: 'Micro' },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg', dir: 'min', layer: 'Micro' },
  { key: 'iron_mg', label: 'Iron', unit: 'mg', dir: 'min', layer: 'Micro' },
  { key: 'zinc_mg', label: 'Zinc', unit: 'mg', dir: 'min', layer: 'Micro' },
  { key: 'folate_mcg', label: 'Folate', unit: 'mcg', dir: 'min', layer: 'Micro' },
  { key: 'b12_mcg', label: 'Vitamin B12', unit: 'mcg', dir: 'min', layer: 'Micro' },
  { key: 'vitE_mg', label: 'Vitamin E', unit: 'mg', dir: 'min', layer: 'Micro' },
  { key: 'vitC_mg', label: 'Vitamin C', unit: 'mg', dir: 'min', layer: 'Micro' },
  { key: 'iodine_mcg', label: 'Iodine', unit: 'mcg', dir: 'min', layer: 'Micro' },
  { key: 'omega3_g', label: 'Omega-3', unit: 'g', dir: 'min', layer: 'Micro' },
];

// Age-band daily reference targets (WHO 2023 + NASEM DRIs).
// Infants under 1 are intentionally out of scope: infant feeding needs medical guidance.
const AGE_BAND_TARGETS = {
  toddler: {
    kcal: 1000,
    protein_g: 16, // FAO safe floor; do not restrict protein in toddlers
    fiber_g: 15, // WHO 2023 ages 2-5 floor (do not overshoot)
    sat_fat_pct_max: 12, // toddlers need whole-fat dairy
    sodium_mg_max: 800, // pull toddler portions before salting
    potassium_mg: 2000,
    iron_mg: 7, // #1 pediatric deficiency
    calcium_mg: 700,
    zinc_mg: 3,
    vitD_iu: 600,
    folate_mcg: 150,
    b12_mcg: 0.9,
    vitE_mg: 6,
    vitC_mg: 15,
    iodine_mcg: 90,
    omega3_g: 0.7,
    budget_weight: 0.48,
  },
  child_4_8: {
    kcal: 1500,
    protein_g: 19,
    fiber_g: 25,
    sat_fat_pct_max: 10,
    sodium_mg_max: 1200,
    potassium_mg: 2300,
    iron_mg: 10,
    calcium_mg: 1000,
    zinc_mg: 5,
    vitD_iu: 600,
    folate_mcg: 200,
    b12_mcg: 1.2,
    vitE_mg: 7,
    vitC_mg: 25,
    iodine_mcg: 90,
    omega3_g: 0.9,
    budget_weight: 0.65,
  },
  child_9_13: {
    kcal: 1800,
    protein_g: 34,
    fiber_g: 26,
    sat_fat_pct_max: 10,
    sodium_mg_max: 1500,
    potassium_mg: 2500,
    iron_mg: 8,
    calcium_mg: 1300,
    zinc_mg: 8,
    vitD_iu: 600,
    folate_mcg: 300,
    b12_mcg: 1.8,
    vitE_mg: 11,
    vitC_mg: 45,
    iodine_mcg: 120,
    omega3_g: 1.0,
    budget_weight: 0.85,
  },
  child: {
    kcal: 1600,
    protein_g: 27,
    fiber_g: 25,
    sat_fat_pct_max: 10,
    sodium_mg_max: 1350,
    potassium_mg: 2400,
    iron_mg: 9,
    calcium_mg: 1150,
    zinc_mg: 6.5,
    vitD_iu: 600,
    folate_mcg: 250,
    b12_mcg: 1.5,
    vitE_mg: 9,
    vitC_mg: 35,
    iodine_mcg: 105,
    omega3_g: 0.95,
    budget_weight: 0.75,
  },
  teen: {
    kcal: 2200,
    protein_g: 46,
    fiber_g: 30,
    sat_fat_pct_max: 10,
    sodium_mg_max: 2300,
    potassium_mg: 3000,
    iron_mg: 11,
    calcium_mg: 1300,
    zinc_mg: 10,
    vitD_iu: 600,
    folate_mcg: 400,
    b12_mcg: 2.4,
    vitE_mg: 15,
    vitC_mg: 70,
    iodine_mcg: 150,
    omega3_g: 1.3,
    budget_weight: 1.0,
  },
};

const BAND_DEFS = {
  toddler: {
    label: 'Toddler',
    range: '1–3y',
    short: 'toddler',
    plural: 'toddlers',
    refWeight: 12,
    refHeight: 88,
    targets: 'toddler',
    budgetWeight: 0.48,
  },
  child: {
    label: 'Child',
    range: '4–12y',
    short: 'child',
    plural: 'children',
    refWeight: 30,
    refHeight: 135,
    targets: 'child',
    budgetWeight: 0.75,
  },
  teen: {
    label: 'Teen',
    range: '13–17y',
    short: 'teen',
    plural: 'teens',
    refWeight: 55,
    refHeight: 163,
    targets: 'teen',
    budgetWeight: 1.0,
  },
  adult: {
    label: 'Adult',
    range: '18–50y',
    short: 'adult',
    plural: 'adults',
    refWeight: 70,
    refHeight: 170,
    targets: null, // use the selected nutrition standard
    budgetWeight: 1.0,
  },
  older: {
    label: 'Older adult',
    range: '51y+',
    short: 'older adult',
    plural: 'older adults',
    refWeight: 70,
    refHeight: 168,
    targets: null, // standard targets + older-adult overrides
    budgetWeight: 1.0,
  },
};

const BAND_ORDER = ['toddler', 'child', 'teen', 'adult', 'older'];

const NUTRIENT_KEYS = [
  'kcal', 'protein_g', 'fiber_g', 'sodium_mg_max', 'potassium_mg',
  'iron_mg', 'calcium_mg', 'zinc_mg', 'vitD_iu', 'folate_mcg',
  'b12_mcg', 'vitE_mg', 'vitC_mg', 'iodine_mcg', 'omega3_g',
];

const ACTIVITY = {
  sedentary: { label: 'Sedentary', mult: 1.2 },
  light: { label: 'Light', mult: 1.375 },
  moderate: { label: 'Moderate', mult: 1.55 },
  active: { label: 'Active', mult: 1.725 },
};

const state = {
  highs: null,
  foods: [],
  foodsById: {},
  standards: {},
  allergens: [],
  budgets: [],
  cuisines: [],
  dietPatterns: [],
  prefs: {
    standardId: 'convergence',
    budgetId: 'usda_thrifty',
    // Legacy count fields are only used to seed profiles on first run or upgrade.
    adults: 2,
    kids: 0,
    toddlers: 1,
    winterVitD: true,
    excludedAllergens: ['gluten'],
    dietPattern: 'omnivore',
    cuisineId: 'western',
    excludedFoods: [],
    profiles: [],
    profilesOpen: false,
  },
  priceOverrides: {},
  checkedItems: {},
  activeTab: 'plan',
};

function loadSavedState() {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEYS.prefs) || 'null');
    if (p && typeof p === 'object') Object.assign(state.prefs, p);
    if (!Array.isArray(state.prefs.excludedAllergens)) state.prefs.excludedAllergens = [];
    if (!Array.isArray(state.prefs.excludedFoods)) state.prefs.excludedFoods = [];
    if (!Array.isArray(state.prefs.profiles) || state.prefs.profiles.length === 0) {
      state.prefs.profiles = legacyProfilesFromCounts(state.prefs);
    }
    state.prefs.profiles = normalizeProfiles(state.prefs.profiles);
    if (state.prefs.profiles.length === 0) {
      state.prefs.profiles = [makeProfile('adult')];
    }
    state.prefs.profilesOpen = Boolean(state.prefs.profilesOpen);
    delete state.prefs.adults;
    delete state.prefs.kids;
    delete state.prefs.toddlers;
    const pr = JSON.parse(localStorage.getItem(STORAGE_KEYS.prices) || 'null');
    if (pr && typeof pr === 'object') state.priceOverrides = pr;
    const ch = JSON.parse(localStorage.getItem(STORAGE_KEYS.checked) || 'null');
    if (ch && typeof ch === 'object') state.checkedItems = ch;
  } catch (_) {}
}

function savePrefs() {
  delete state.prefs.adults;
  delete state.prefs.kids;
  delete state.prefs.toddlers;
  localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(state.prefs));
}
function savePrices() { localStorage.setItem(STORAGE_KEYS.prices, JSON.stringify(state.priceOverrides)); }
function saveChecked() { localStorage.setItem(STORAGE_KEYS.checked, JSON.stringify(state.checkedItems)); }

let profileSeq = 1;
function nextProfileId() { return `p${profileSeq++}`; }

function makeProfile(band = 'adult') {
  return {
    id: nextProfileId(),
    name: '',
    band: BAND_DEFS[band] ? band : 'adult',
    details: { age: '', sex: 'prefer', height: '', weight: '', activity: 'moderate' },
  };
}

function legacyProfilesFromCounts(prefs) {
  const out = [];
  const legacy = {
    adult: Math.max(0, Number(prefs.adults) || 0),
    child: Math.max(0, Number(prefs.kids) || 0),
    toddler: Math.max(0, Number(prefs.toddlers) || 0),
  };
  for (const band of [...BAND_ORDER].reverse()) {
    for (let i = 0; i < legacy[band]; i++) out.push(makeProfile(band));
  }
  return out;
}

function normalizeProfiles(profiles) {
  const out = [];
  if (!Array.isArray(profiles)) return out;
  for (const raw of profiles) {
    if (!raw || typeof raw !== 'object' || !BAND_DEFS[raw.band]) continue;
    const details = raw.details || {};
    const rawAge = details.age ?? '';
    const ageNum = Number.parseFloat(rawAge);
    const safeAge = Number.isFinite(ageNum) && ageNum >= 1 ? String(rawAge) : '';
    const id = typeof raw.id === 'string' && raw.id ? raw.id : nextProfileId();
    const match = /^p(\d+)$/.exec(id);
    if (match) profileSeq = Math.max(profileSeq, Number(match[1]) + 1);
    out.push({
      id,
      name: typeof raw.name === 'string' ? raw.name : '',
      band: raw.band,
      details: {
        age: safeAge,
        sex: ['prefer', 'female', 'male', 'other'].includes(details.sex) ? details.sex : 'prefer',
        height: details.height ?? '',
        weight: details.weight ?? '',
        activity: ACTIVITY[details.activity] ? details.activity : 'moderate',
      },
    });
  }
  return out;
}

function profileNum(value) {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function clampNum(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

function countProfiles() {
  const counts = { toddler: 0, child: 0, teen: 0, adult: 0, older: 0 };
  for (const p of state.prefs.profiles) {
    if (counts[p.band] !== undefined) counts[p.band] += 1;
  }
  return counts;
}

function resolveBandBase(band, age, std) {
  if (band === 'adult') {
    return { targets: { ...std.targets }, basis: 'Band average', budgetWeight: 1.0 };
  }
  if (band === 'older') {
    return {
      targets: {
        ...std.targets,
        calcium_mg: Math.max(std.targets.calcium_mg || 0, 1200),
        vitD_iu: Math.max(std.targets.vitD_iu || 0, 800),
      },
      basis: 'Band average',
      budgetWeight: 1.0,
    };
  }
  if (band === 'child') {
    if (age !== null && age >= 4 && age <= 8) {
      return {
        targets: { ...AGE_BAND_TARGETS.child_4_8 },
        basis: 'Age 4–8',
        budgetWeight: AGE_BAND_TARGETS.child_4_8.budget_weight,
      };
    }
    if (age !== null && age >= 9 && age <= 12) {
      return {
        targets: { ...AGE_BAND_TARGETS.child_9_13 },
        basis: 'Age 9–12',
        budgetWeight: AGE_BAND_TARGETS.child_9_13.budget_weight,
      };
    }
    return {
      targets: { ...AGE_BAND_TARGETS.child },
      basis: 'Band average',
      budgetWeight: AGE_BAND_TARGETS.child.budget_weight,
    };
  }
  const entry = AGE_BAND_TARGETS[band] || AGE_BAND_TARGETS.child;
  return {
    targets: { ...entry },
    basis: 'Band average',
    budgetWeight: entry.budget_weight ?? 1.0,
  };
}

function applySexTargetOverrides(band, sex, targets) {
  const t = { ...targets };
  let label = '';
  if (band === 'adult' && sex === 'female' && (t.iron_mg || 0) < 18) {
    t.iron_mg = 18;
    label = 'Adult female 19–50';
  } else if (band === 'teen' && sex === 'female' && (t.iron_mg || 0) < 15) {
    t.iron_mg = 15;
    label = 'Teen female';
  }
  return { targets: t, label };
}

function estimateEnergy(person, band, baseTargets, baseBasis) {
  const d = person.details || {};
  const age = profileNum(d.age);
  const weight = profileNum(d.weight);
  const height = profileNum(d.height);
  const sex = d.sex || 'prefer';
  const activity = ACTIVITY[d.activity] || ACTIVITY.moderate;
  const refWeight = BAND_DEFS[band]?.refWeight || 70;
  let kcal = baseTargets.kcal;
  let basis = baseBasis;

  if ((band === 'adult' || band === 'older') && age && weight && height) {
    const offset = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
    const bmr = 10 * weight + 6.25 * height - 5 * age + offset;
    kcal = bmr * activity.mult;
    basis = 'Mifflin–St Jeor';
  } else if (weight) {
    kcal =
      baseTargets.kcal *
      clampNum(weight / refWeight, 0.75, 1.35) *
      (activity.mult / ACTIVITY.moderate.mult);
    basis = d.activity && d.activity !== 'moderate' ? 'Weight + activity' : 'Weight-scaled';
  } else if (d.activity && d.activity !== 'moderate') {
    kcal = baseTargets.kcal * (activity.mult / ACTIVITY.moderate.mult);
    basis = 'Band + activity';
  }

  return { kcal: Math.round(kcal / 10) * 10, basis };
}

function resolvePerson(person, std) {
  const band = BAND_DEFS[person.band] ? person.band : 'adult';
  const details = person.details || {};
  const age = profileNum(details.age);
  const sex = details.sex || 'prefer';
  const base = resolveBandBase(band, age, std);
  const sexResult = applySexTargetOverrides(band, sex, base.targets);
  const energy = estimateEnergy(person, band, base.targets, base.basis);
  const nutrientBasis = sexResult.label || base.basis;
  return {
    band,
    targets: { ...sexResult.targets, kcal: energy.kcal },
    kcal: energy.kcal,
    energyBasis: energy.basis,
    nutrientBasis,
    budgetWeight: base.budgetWeight,
    personalized:
      energy.basis !== 'Band average' || nutrientBasis !== 'Band average',
  };
}

function formatCounts(counts) {
  const parts = [];
  for (const band of [...BAND_ORDER].reverse()) {
    const n = counts[band] || 0;
    if (!n) continue;
    parts.push(`${n} ${n === 1 ? BAND_DEFS[band].short : BAND_DEFS[band].plural}`);
  }
  return parts.join(', ') || '1 adult';
}

function escapeAttr(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;');
}

function getPrice(food) {
  const override = state.priceOverrides[food.id];
  return typeof override === 'number' && override >= 0 ? override : food.price_per_serving;
}

function getCuisine() {
  return state.cuisines.find((c) => c.id === state.prefs.cuisineId) || state.cuisines[0] || null;
}

function getDietPattern() {
  return state.dietPatterns.find((d) => d.id === state.prefs.dietPattern) || state.dietPatterns[0] || null;
}

// Fortified oat milk shares the "dairy" shelf group for planning convenience but is plant-based.
const PLANT_DAIRY_IDS = new Set(['fortified_oat_milk']);

function getEligibleFoods(excludedAllergens = state.prefs.excludedAllergens) {
  const diet = getDietPattern();
  const cuisine = getCuisine();
  const pantry = new Set(cuisine?.pantry || []);
  const excludedGroups = new Set(diet?.excludedGroups || []);
  const disliked = new Set(state.prefs.excludedFoods || []);
  return state.foods.filter((f) => {
    if (pantry.size > 0 && !pantry.has(f.id)) return false;
    if (f.allergens.some((a) => excludedAllergens.includes(a))) return false;
    if (disliked.has(f.id)) return false;
    if (excludedGroups.has(f.group) && !PLANT_DAIRY_IDS.has(f.id)) return false;
    return true;
  });
}

function getHouseholdTargets(std) {
  const people = state.prefs.profiles.map((p) => resolvePerson(p, std));
  if (people.length === 0) people.push(resolvePerson(makeProfile('adult'), std));

  const daily = {};
  for (const k of NUTRIENT_KEYS) daily[k] = 0;
  let maxSatKcal = 0;
  let budgetWeight = 0;

  for (const person of people) {
    for (const k of NUTRIENT_KEYS) daily[k] += person.targets[k] || 0;
    maxSatKcal += person.targets.kcal * ((person.targets.sat_fat_pct_max || 10) / 100);
    budgetWeight += person.budgetWeight;
  }

  const totalKcal = daily.kcal || 2000;
  daily.sat_fat_pct_max = (maxSatKcal / totalKcal) * 100;

  return {
    daily,
    counts: countProfiles(),
    energyRatio: daily.kcal / 2000,
    budgetWeight,
    people,
  };
}

function getWatchedNutrients() {
  const watched = new Set();
  for (const a of state.allergens) {
    if (state.prefs.excludedAllergens.includes(a.id)) {
      a.watch_nutrients.forEach((n) => watched.add(n));
    }
  }
  for (const n of getDietPattern()?.watchNutrients || []) watched.add(n);
  if (state.prefs.winterVitD) watched.add('vitD_iu');
  const counts = countProfiles();
  if (counts.toddler > 0 || counts.child > 0 || counts.teen > 0) {
    watched.add('iron_mg');
    watched.add('calcium_mg');
    watched.add('vitD_iu');
  }
  if (counts.older > 0) {
    watched.add('calcium_mg');
    watched.add('vitD_iu');
    watched.add('b12_mcg');
  }
  return watched;
}

function isTargetMet(meta, val, tgt) {
  const eps = 1e-4 * Math.max(1, Math.abs(tgt));
  return meta.dir === 'max' ? val <= tgt * 1.01 + eps : val >= tgt * 0.95 - eps;
}

function getTargetShortfalls(dailyAvg, household) {
  const gaps = [];
  for (const m of NUTRIENT_META) {
    const val = dailyAvg[m.key] || 0;
    const tgt = household.daily[m.targetKey || m.key];
    if (!isTargetMet(m, val, tgt)) gaps.push({ ...m, val, tgt });
  }
  return gaps;
}

function emptyWeekTotals() {
  return {
    cost: 0, kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, sat_fat_g: 0, fiber_g: 0,
    sodium_mg: 0, potassium_mg: 0, iron_mg: 0, calcium_mg: 0, zinc_mg: 0,
    vitD_iu: 0, folate_mcg: 0, b12_mcg: 0, vitE_mg: 0, vitC_mg: 0, iodine_mcg: 0, omega3_g: 0,
    grams: 0,
  };
}

/**
 * Two-pass solve:
 *  1. Hard pass — nutrient floors/ceilings and food-group minimums are constraints,
 *     objective is food cost only. This is the true minimum cost that meets targets,
 *     so relaxing an allergen can never increase it.
 *  2. Fallback pass — only used when the hard pass is infeasible. Adds normalized
 *     shortfall slacks so the page can still show a minimum-shortfall basket. The
 *     fallback is labelled and never used for the allergen-cost baseline.
 */
function solveLP(excludedAllergens, household) {
  const hard = solveLPCore(excludedAllergens, household, false);
  if (hard.status === 'Optimal' && !hard.hardIncomplete) {
    return { ...hard, nutrientShortfalls: [], groupShortfalls: [], feasible: true };
  }
  const soft = solveLPCore(excludedAllergens, household, true);
  return { ...soft, feasible: false };
}

function solveLPCore(excludedAllergens, household, soft) {
  const eligible = getEligibleFoods(excludedAllergens);
  const E_week = household.daily.kcal * 7;
  const er = household.energyRatio;
  const minNutrients = NUTRIENT_META.filter((m) => m.dir === 'min');
  const groupSpecs = [
    { name: 'legume', groups: ['legume'], target: 5 * er },
    { name: 'grain', groups: ['grain_starch'], target: 12 * er },
    { name: 'veg_all', groups: ['veg_leafy', 'veg_cruciferous', 'veg_other'], target: 18 * er },
    { name: 'veg_leafy', groups: ['veg_leafy'], target: 5 * er },
    { name: 'veg_cruc', groups: ['veg_cruciferous'], target: 5 * er },
    { name: 'fruit', groups: ['fruit'], target: 10 * er },
  ];

  if (eligible.length === 0) {
    const weekTotals = emptyWeekTotals();
    const dailyAvg = {};
    for (const [k, v] of Object.entries(weekTotals)) dailyAvg[k] = v / 7;
    dailyAvg.sat_fat_pct = 0;
    dailyAvg.energy_density = 0;
    return {
      status: 'Infeasible',
      objective: 0,
      quantities: {},
      weekTotals,
      dailyAvg,
      groupShortfalls: groupSpecs.map((s) => ({ name: s.name, achieved: 0, target: s.target })),
      nutrientShortfalls: getTargetShortfalls(dailyAvg, household),
      mode: soft ? 'soft' : 'hard',
      hardIncomplete: !soft,
    };
  }

  const objTerms = eligible.map((f) => `${getPrice(f).toFixed(4)} x_${f.id}`);
  const constraints = [];
  const penaltyFor = (target) => (200 / Math.max(1, target)).toFixed(6);
  let hardIncomplete = false;

  const kcalSum = eligible.map((f) => `${f.kcal} x_${f.id}`).join(' + ');
  if (soft) {
    objTerms.push(`0.05 s_kcal_lo`, `0.05 s_kcal_hi`);
    constraints.push(` c_kcal_lo: ${kcalSum} + 1 s_kcal_lo >= ${(E_week * 0.97).toFixed(2)}`);
    constraints.push(` c_kcal_hi: ${kcalSum} - 1 s_kcal_hi <= ${(E_week * 1.03).toFixed(2)}`);
  } else {
    constraints.push(` c_kcal_lo: ${kcalSum} >= ${(E_week * 0.97).toFixed(2)}`);
    constraints.push(` c_kcal_hi: ${kcalSum} <= ${(E_week * 1.03).toFixed(2)}`);
  }

  for (const m of minNutrients) {
    const target = household.daily[m.key] * 7;
    const floor = target * 0.95;
    const terms = eligible
      .filter((f) => (f[m.key] || 0) > 0)
      .map((f) => `${f[m.key]} x_${f.id}`);
    if (soft) {
      objTerms.push(`${penaltyFor(target)} s_${m.key}`);
      const lhs = terms.length > 0 ? `${terms.join(' + ')} + 1 s_${m.key}` : `1 s_${m.key}`;
      constraints.push(` c_${m.key}: ${lhs} >= ${floor.toFixed(2)}`);
    } else if (terms.length > 0) {
      constraints.push(` c_${m.key}: ${terms.join(' + ')} >= ${floor.toFixed(2)}`);
    } else {
      hardIncomplete = true;
    }
  }

  const satTerms = eligible
    .filter((f) => (f.sat_fat_g || 0) > 0)
    .map((f) => `${(f.sat_fat_g * 9).toFixed(2)} x_${f.id}`);
  if (satTerms.length > 0) {
    const maxSatKcal = E_week * (household.daily.sat_fat_pct_max / 100);
    if (soft) {
      objTerms.push(`${penaltyFor(maxSatKcal)} s_satfat`);
      constraints.push(` c_satfat: ${satTerms.join(' + ')} - 1 s_satfat <= ${(maxSatKcal * 1.01).toFixed(2)}`);
    } else {
      constraints.push(` c_satfat: ${satTerms.join(' + ')} <= ${(maxSatKcal * 1.01).toFixed(2)}`);
    }
  }

  const naTerms = eligible
    .filter((f) => (f.sodium_mg || 0) > 0)
    .map((f) => `${f.sodium_mg} x_${f.id}`);
  if (naTerms.length > 0) {
    const maxNa = household.daily.sodium_mg_max * 7;
    if (soft) {
      objTerms.push(`${penaltyFor(maxNa)} s_sodium`);
      constraints.push(` c_sodium: ${naTerms.join(' + ')} - 1 s_sodium <= ${(maxNa * 1.01).toFixed(2)}`);
    } else {
      constraints.push(` c_sodium: ${naTerms.join(' + ')} <= ${(maxNa * 1.01).toFixed(2)}`);
    }
  }

  for (const spec of groupSpecs) {
    const terms = eligible
      .filter((f) => spec.groups.includes(f.group))
      .map((f) => `1 x_${f.id}`);
    if (soft) {
      objTerms.push(`${penaltyFor(spec.target)} s_grp_${spec.name}`);
      const lhs = terms.length > 0 ? `${terms.join(' + ')} + 1 s_grp_${spec.name}` : `1 s_grp_${spec.name}`;
      constraints.push(` c_grp_${spec.name}: ${lhs} >= ${spec.target.toFixed(2)}`);
    } else if (terms.length > 0) {
      constraints.push(` c_grp_${spec.name}: ${terms.join(' + ')} >= ${spec.target.toFixed(2)}`);
    } else {
      hardIncomplete = true;
    }
  }

  const bounds = [];
  for (const f of eligible) {
    let maxServ = 6 * er;
    if (f.group === 'grain_starch' || f.group === 'dairy') maxServ = 10 * er;
    if (f.id === 'eggs') maxServ = 7 * er;
    if (f.id === 'evoo') maxServ = 10 * er;
    if (f.id === 'iodized_salt') maxServ = 7 * er;
    if (f.id === 'flax_ground') maxServ = 7 * er;
    bounds.push(` 0 <= x_${f.id} <= ${maxServ.toFixed(2)}`);
  }

  const lpText = [
    'Minimize',
    ' obj: ' + (objTerms.length > 0 ? objTerms.join(' + ') : '0'),
    'Subject To',
    ...constraints,
    'Bounds',
    ...bounds,
    'End',
  ].join('\n');

  const sol = state.highs.solve(lpText);
  const quantities = {};
  const weekTotals = emptyWeekTotals();

  for (const f of eligible) {
    const col = sol.Columns?.[`x_${f.id}`];
    const q = col ? Math.max(0, col.Primal || 0) : 0;
    if (q > 0.05) {
      quantities[f.id] = q;
      weekTotals.cost += q * getPrice(f);
      weekTotals.grams += q * f.serving_g;
      for (const k of Object.keys(weekTotals)) {
        if (k === 'cost' || k === 'grams') continue;
        weekTotals[k] += q * (f[k] || 0);
      }
    }
  }

  const dailyAvg = {};
  for (const [k, v] of Object.entries(weekTotals)) dailyAvg[k] = v / 7;
  dailyAvg.sat_fat_pct = dailyAvg.kcal > 0 ? ((dailyAvg.sat_fat_g * 9) / dailyAvg.kcal) * 100 : 0;
  dailyAvg.energy_density = dailyAvg.grams > 0 ? dailyAvg.kcal / dailyAvg.grams : 0;

  const groupShortfalls = groupSpecs
    .map((spec) => {
      const ids = new Set(
        eligible.filter((f) => spec.groups.includes(f.group)).map((f) => f.id)
      );
      let achieved = 0;
      for (const [id, q] of Object.entries(quantities)) {
        if (ids.has(id)) achieved += q;
      }
      return achieved + 1e-4 * Math.max(1, spec.target) < spec.target
        ? { name: spec.name, achieved, target: spec.target }
        : null;
    })
    .filter(Boolean);

  return {
    status: sol.Status,
    objective: sol.ObjectiveValue,
    quantities,
    weekTotals,
    dailyAvg,
    groupShortfalls,
    nutrientShortfalls: getTargetShortfalls(dailyAvg, household),
    mode: soft ? 'soft' : 'hard',
    hardIncomplete: soft ? false : hardIncomplete,
  };
}

function mapBasketToThemeWeek(lpResult, household) {
  const cuisine = getCuisine();
  const pantry = new Set(cuisine?.pantry || []);
  const dayTemplates = cuisine?.days || [];
  const cap = Math.max(1, household?.energyRatio || 2);
  const mealPattern = cuisine?.meals || {
    breakfast: [['grain_starch'], ['dairy', 'egg'], ['fruit'], ['nut_seed']],
    lunch: [['legume', 'fish_fatty', 'shellfish', 'egg'], ['grain_starch'], ['veg_leafy', 'veg_cruciferous', 'veg_other']],
    snack: [['fruit'], ['dairy', 'nut_seed']],
  };

  const basket = Object.entries(lpResult.quantities)
    .map(([id, qty]) => ({ food: state.foodsById[id], qty }))
    .filter((x) => x.food && x.food.id !== 'iodized_salt')
    .sort((a, b) => b.qty - a.qty);

  const rem = Object.fromEntries(basket.map((b) => [b.food.id, b.qty]));
  const rank = (food) => (pantry.has(food.id) ? 0 : 1);
  const take = (groups, maxItems = 2) => {
    const out = [];
    const candidates = basket.filter((b) => groups.includes(b.food.group) && rem[b.food.id] >= 0.25);
    candidates.sort((a, b) => rank(a.food) - rank(b.food) || rem[b.food.id] - rem[a.food.id]);
    for (const c of candidates.slice(0, maxItems)) {
      const share = Math.min(rem[c.food.id], cap, Math.max(0.25, c.qty / 7));
      rem[c.food.id] -= share;
      out.push({ food: c.food, qty: share });
    }
    return out;
  };

  const buildMeal = (pattern, fallbackGroups) => {
    const items = pattern.flatMap((groups) => take(groups, 1));
    return items.length > 0 ? items : take(fallbackGroups, 1);
  };

  const mergeMeal = (items) => {
    const merged = new Map();
    for (const item of items) {
      const prev = merged.get(item.food.id);
      if (prev) prev.qty += item.qty;
      else merged.set(item.food.id, { ...item });
    }
    return [...merged.values()];
  };

  return dayTemplates.map((tpl) => {
    const breakfast = mergeMeal(buildMeal(mealPattern.breakfast, ['grain_starch', 'fruit']));
    const lunch = mergeMeal(buildMeal(mealPattern.lunch, ['legume', 'grain_starch', 'veg_other']));
    const dinner = mergeMeal([
      ...take(tpl.focus.slice(0, 2), 2),
      ...take(tpl.focus.slice(2), 2),
      ...take(['fat_oil'], 1),
    ]);
    const snack = mergeMeal(buildMeal(mealPattern.snack, ['fruit']));
    const all = [...breakfast, ...lunch, ...dinner, ...snack];
    const dayCost = all.reduce((s, x) => s + x.qty * getPrice(x.food), 0);
    const dayKcal = all.reduce((s, x) => s + x.qty * x.food.kcal, 0);
    return {
      ...tpl,
      dish: dishFor(tpl),
      meals: { breakfast, lunch, dinner, snack },
      dayCost,
      dayKcal,
    };
  });
}

function dishFor(day) {
  const diet = state.prefs.dietPattern;
  if (diet === 'vegan' && day.dishVegan) return day.dishVegan;
  if ((diet === 'vegetarian' || diet === 'vegan') && day.dishVeg) return day.dishVeg;
  return day.dish;
}

function fmt(n, decimals = 0) {
  return Number(n).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function renderAll() {
  if (!state.highs) return;
  const std = state.standards[state.prefs.standardId] || state.standards.convergence;
  const household = getHouseholdTargets(std);
  const watched = getWatchedNutrients();
  const cuisine = getCuisine();
  const planBtn = document.getElementById('tab-btn-plan');
  if (planBtn && cuisine) planBtn.textContent = `7-Day ${cuisine.shortName} Plan`;

  const unrestricted = solveLP([], household);
  const active =
    state.prefs.excludedAllergens.length === 0
      ? unrestricted
      : solveLP(state.prefs.excludedAllergens, household);

  const budget = state.budgets.find((b) => b.id === state.prefs.budgetId) || state.budgets[0];
  const budgetWeekly = budget.weekly_usd_adult * household.budgetWeight;
  const budgetDiff = active.weekTotals.cost - budgetWeekly;

  const noAllergens = state.prefs.excludedAllergens.length === 0;
  const comparable = unrestricted.feasible && active.feasible;
  const premiumUsd = comparable
    ? Math.max(0, active.weekTotals.cost - unrestricted.weekTotals.cost)
    : null;
  const premiumPct =
    comparable && unrestricted.weekTotals.cost > 0
      ? (premiumUsd / unrestricted.weekTotals.cost) * 100
      : null;

  const costLabel = document.getElementById('kpi-cost-label');
  if (costLabel) {
    costLabel.textContent = active.feasible
      ? 'Minimum Weekly Cost (targets met)'
      : 'Minimum-Shortfall Weekly Cost';
  }
  document.getElementById('kpi-cost').textContent = `$${fmt(active.weekTotals.cost, 2)}`;
  document.getElementById('kpi-cost-sub').textContent =
    `$${fmt(active.dailyAvg.cost, 2)}/day · ${budgetDiff <= 0 ? `$${fmt(Math.abs(budgetDiff), 2)} under` : `$${fmt(budgetDiff, 2)} over`} ${budget.name.split('—')[1]?.trim() || budget.name}${active.feasible ? '' : ' · fallback estimate — targets short'}`;
  document.getElementById('kpi-cost-sub').className = 'kpi-sub ' + (budgetDiff <= 0 ? 'good' : 'warn');

  const premiumEl = document.getElementById('kpi-premium');
  const premiumSubEl = document.getElementById('kpi-premium-sub');
  if (noAllergens) {
    premiumEl.textContent = '$0.00';
    premiumSubEl.textContent = 'No allergens excluded';
    premiumSubEl.className = 'kpi-sub';
  } else if (comparable) {
    premiumEl.textContent = `+$${fmt(premiumUsd, 2)}/wk`;
    premiumSubEl.textContent =
      premiumUsd < 0.005
        ? 'No cost effect — the cheapest target-meeting basket already avoids these foods'
        : `+${fmt(premiumPct, 1)}% vs. unrestricted ($${fmt(unrestricted.weekTotals.cost, 2)}/wk)`;
    premiumSubEl.className = 'kpi-sub ' + (premiumPct > 10 ? 'warn' : '');
  } else if (!active.feasible) {
    premiumEl.textContent = 'n/a';
    premiumSubEl.textContent =
      'Restricted basket cannot meet all targets food-only — see shortfalls below';
    premiumSubEl.className = 'kpi-sub warn';
  } else {
    premiumEl.textContent = 'n/a';
    premiumSubEl.textContent = 'Baseline cannot meet all targets food-only';
    premiumSubEl.className = 'kpi-sub warn';
  }

  document.getElementById('kpi-kcal').textContent = `${fmt(active.dailyAvg.kcal)} kcal`;
  document.getElementById('kpi-kcal-sub').textContent =
    `${fmt(active.dailyAvg.protein_g)}g pro · ${fmt(active.dailyAvg.fiber_g)}g fibre · ${fmt(active.dailyAvg.energy_density, 2)} kcal/g`;

  renderAllergenImpacts(active, household);
  const allergenNote = document.getElementById('allergen-note');
  if (allergenNote) {
    if (noAllergens) {
      allergenNote.textContent =
        'Select an allergen to exclude it. Active chips show the marginal weekly cost of that exclusion.';
    } else if (comparable) {
      allergenNote.textContent =
        premiumUsd < 0.005
          ? 'The selected restrictions do not change the cheapest target-meeting basket (non-binding).'
          : 'Premium is the extra weekly cost to meet the same targets without the selected foods. Chip badges show each exclusion’s marginal cost.';
    } else if (!active.feasible) {
      allergenNote.textContent =
        'Premium is unavailable because the restricted basket cannot meet all targets food-only.';
    } else {
      allergenNote.textContent =
        'Premium is unavailable because the unrestricted baseline cannot meet all targets food-only.';
    }
  }

  const gaps = active.nutrientShortfalls || getTargetShortfalls(active.dailyAvg, household);
  const metCount = NUTRIENT_META.length - gaps.length;
  const groupGapCount = active.groupShortfalls?.length || 0;
  document.getElementById('kpi-score').textContent = `${metCount}/${NUTRIENT_META.length}`;
  document.getElementById('kpi-score-sub').textContent =
    gaps.length === 0
      ? groupGapCount > 0
        ? `Nutrients met; ${groupGapCount} food-group minimum${groupGapCount === 1 ? '' : 's'} short`
        : 'All household targets met'
      : `Shortfall: ${gaps.map((g) => g.label).join(', ')}${groupGapCount > 0 ? ` · food groups: ${active.groupShortfalls.map((g) => g.name).join(', ')}` : ''}`;
  document.getElementById('kpi-score-sub').className =
    'kpi-sub ' + (gaps.length === 0 && groupGapCount === 0 ? 'good' : 'warn');

  renderWatchAlerts(active, household, std);
  renderPlanTab(active, household);
  renderNutrientsTab(active, household, std, watched);
  renderShoppingTab(active, household);
  renderPricesTab();
  renderCitationsTab();
}

function renderAllergenImpacts(active, household) {
  const impacts = {};
  if (active.feasible && state.prefs.excludedAllergens.length > 0) {
    for (const id of state.prefs.excludedAllergens) {
      const relaxedList = state.prefs.excludedAllergens.filter((a) => a !== id);
      const relaxed = solveLP(relaxedList, household);
      impacts[id] = relaxed.feasible
        ? Math.max(0, active.weekTotals.cost - relaxed.weekTotals.cost)
        : null;
    }
  }
  document.querySelectorAll('#allergen-chips .chip').forEach((btn) => {
    const id = btn.dataset.allergen;
    const base = state.allergens.find((a) => a.id === id)?.name || id;
    if (btn.classList.contains('active') && impacts[id] !== undefined) {
      const cost = impacts[id];
      const label =
        cost === null ? '—' : cost < 0.005 ? 'no effect' : `+$${fmt(cost, 2)}`;
      btn.innerHTML = `${base} <span class="chip-impact">${label}</span>`;
      btn.title =
        cost === null
          ? 'Allowing this allergen does not produce a target-meeting basket.'
          : cost < 0.005
            ? 'This exclusion does not change the cheapest target-met basket.'
            : `Allowing this allergen would save $${fmt(cost, 2)}/week.`;
    } else {
      btn.textContent = base;
      btn.title = '';
    }
  });
}

function renderWatchAlerts(active, household, std) {
  const el = document.getElementById('watch-alerts');
  const boxes = [];

  if (household.counts.toddler > 0) {
    boxes.push(`
      <div class="alert alert-warn">
        <strong>Toddler scaling active (${household.counts.toddler} × age 1–3y):</strong>
        Added the 1–3y band baseline: 1,000 kcal, 7 mg iron, 700 mg calcium, 3 mg zinc,
        15 g WHO fibre floor, and strict ≤800 mg sodium cap per toddler. Personalized weight/activity
        profiles adjust energy from that baseline.
        <em>Kitchen rule:</em> pull toddler portions <strong>before salting or adding heat</strong>, serve whole-fat dairy, and do not force adult fibre loads.
      </div>
    `);
  }

  if (household.counts.older > 0) {
    boxes.push(`
      <div class="alert">
        <strong>Older adult scaling active (${household.counts.older} × age 51y+):</strong>
        Calcium floor raised to <strong>1,200 mg/day</strong> and vitamin D to <strong>800 IU/day</strong>.
        Protein stays at the standard floor; check B12 intake and fortified foods if appetite or absorption is reduced.
      </div>
    `);
  }

  if (state.prefs.winterVitD) {
    const vitD = active.dailyAvg.vitD_iu;
    const tgt = household.daily.vitD_iu;
    boxes.push(`
      <div class="alert ${vitD >= tgt * 0.95 ? 'alert-good' : 'alert-warn'}">
        <strong>Winter Vitamin D (&gt;35°N, Oct–Mar):</strong>
        LP basket supplies <strong>${fmt(vitD)} IU/day</strong> vs. ${fmt(tgt)} IU household target.
        ${
          vitD >= tgt * 0.95
            ? 'Covered from fatty fish, UV mushrooms, and fortified milk/eggs.'
            : `Short by ${fmt(tgt - vitD)} IU/day — take a standard D3 supplement (600–1,000 IU/person).`
        }
      </div>
    `);
  }

  const diet = getDietPattern();
  if (diet && diet.id !== 'omnivore') {
    const names = diet.watchNutrients
      .map((k) => NUTRIENT_META.find((m) => m.key === k)?.label || k)
      .join(', ');
    boxes.push(`
      <div class="alert">
        <strong>${diet.name} pattern active:</strong> ${diet.summary}
        ${names ? `Watch: <em>${names}</em>.` : ''}
        <a href="${diet.citation.url}" target="_blank" rel="noopener">[source]</a>
      </div>
    `);
  }

  if (state.prefs.excludedFoods.length > 0) {
    const names = state.prefs.excludedFoods
      .map((id) => state.foodsById[id]?.name || id)
      .join(', ');
    boxes.push(`
      <div class="alert">
        <strong>Food dislikes excluded from the LP:</strong> ${names}.
      </div>
    `);
  }

  for (const a of state.allergens) {
    if (!state.prefs.excludedAllergens.includes(a.id)) continue;
    boxes.push(`
      <div class="alert">
        <strong>${a.name} excluded</strong>
        <span class="badge">${a.evidence} evidence</span> —
        Watch: <em>${a.watch_nutrients.map((k) => NUTRIENT_META.find((m) => m.key === k)?.label || k).join(', ')}</em>.
        ${a.mechanism}
        <a href="${a.citation.url}" target="_blank" rel="noopener">[source]</a>
      </div>
    `);
  }

  el.innerHTML = boxes.join('');
}

function renderPlanTab(active, household) {
  const el = document.getElementById('tab-plan');
  const cuisine = getCuisine();
  const days = mapBasketToThemeWeek(active, household);
  const lpRows = Object.entries(active.quantities)
    .map(([id, qty]) => ({ food: state.foodsById[id], qty, cost: qty * getPrice(state.foodsById[id]) }))
    .sort((a, b) => b.cost - a.cost)
    .map(
      (r) => `
      <tr>
        <td><strong>${r.food.name}</strong></td>
        <td>${fmt(r.qty, 1)} × ${r.food.serving_label}</td>
        <td>$${fmt(r.cost, 2)}</td>
        <td class="muted small">${fmt(r.qty * r.food.kcal)} kcal</td>
      </tr>
    `
    )
    .join('');

  const citeLinks = (cuisine?.citations || [])
    .map((c) => `<a href="${c.url}" target="_blank" rel="noopener">[${c.label}]</a>`)
    .join(' ');
  const cuisineBanner = cuisine
    ? `
      <div class="cuisine-banner">
        <h3>${cuisine.name} <span class="badge">${cuisine.region}</span></h3>
        <p>${cuisine.summary}</p>
        <p class="muted small">
          ${(cuisine.pantry || []).length} pantry foods define the optimisation pool;
          foods outside this cuisine are not considered. Day dishes are planning prompts — the LP basket
          adapts to your allergens and diet pattern. ${citeLinks}
        </p>
      </div>
    `
    : '';

  el.innerHTML = `
    ${cuisineBanner}
    <div class="week-grid">
      ${days
        .map(
          (d) => `
        <article class="day-card">
          <div class="day-head">
            <div>
              <h3>${d.day} · <span>${d.theme}</span></h3>
              <p class="muted small">${d.desc}</p>
              <p class="dish-line">${d.dish}</p>
            </div>
            <div class="day-meta">
              <strong>$${fmt(d.dayCost, 2)}</strong>
              <span>~${fmt(d.dayKcal)} kcal mapped</span>
            </div>
          </div>
          <div class="meals-list">
            ${Object.entries(d.meals)
              .map(
                ([mealName, items]) => `
              <div class="meal-row">
                <span class="meal-label">${mealName}</span>
                <span class="meal-items">${
                  items.length === 0
                    ? '<span class="muted">Leftovers / flex</span>'
                    : items
                        .map(
                          (x) =>
                            `${x.food.name} <small class="muted">(${fmt(x.qty, 1)} × ${x.food.serving_label})</small>`
                        )
                        .join(' + ')
                }</span>
              </div>
            `
              )
              .join('')}
          </div>
        </article>
      `
        )
        .join('')}
    </div>

    <div class="panel" style="margin-top:1rem">
      <h3 style="margin-top:0">HiGHS WASM LP Weekly Basket</h3>
      <p class="muted small" style="margin-top:0">
        Solver status: <strong>${active.status}</strong> ·
        ${
          active.feasible
            ? 'hard-constraint optimum: every household nutrient floor/ceiling and food-group minimum is met. The objective is food cost only, so relaxing an allergen cannot increase this number.'
            : `minimum-shortfall fallback: food-only targets cannot all be met${active.nutrientShortfalls.length ? ` (${active.nutrientShortfalls.map((g) => g.label).join(', ')})` : ''}${active.groupShortfalls.length ? `; food groups short: ${active.groupShortfalls.map((g) => g.name).join(', ')}` : ''}. Quantities balance normalized shortfall penalties against food cost; cost is a fallback estimate, not an allergen-premium baseline.`
        }
      </p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Food</th><th>Weekly Servings</th><th>Weekly Cost</th><th>Weekly Energy</th></tr></thead>
          <tbody>${lpRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderNutrientsTab(active, household, std, watched) {
  const el = document.getElementById('tab-nutrients');
  const rows = NUTRIENT_META.map((m) => {
    const val = active.dailyAvg[m.key];
    const tgt = household.daily[m.targetKey || m.key];
    const pct = (val / tgt) * 100;
    const isOk = isTargetMet(m, val, tgt);
    const isWarn = !isOk && (m.dir === 'max' ? val <= tgt * 1.15 : val >= tgt * 0.75);
    const barClass = isOk ? 'bar-good' : isWarn ? 'bar-warn' : 'bar-bad';
    return `
      <tr>
        <td>
          <strong>${m.label}</strong>
          ${watched.has(m.key) ? '<span class="badge badge-watch">watch</span>' : ''}
          <div class="muted small">${m.layer}</div>
        </td>
        <td><strong>${fmt(val, m.unit === 'g' || val < 20 ? 1 : 0)} ${m.unit}</strong></td>
        <td>${m.dir === 'max' ? '≤ ' : '≥ '}${fmt(tgt, tgt < 10 ? 1 : 0)} ${m.unit}</td>
        <td>
          <div class="bar-wrap"><div class="bar ${barClass}" style="width:${Math.min(100, pct)}%"></div></div>
          <span class="small muted">${fmt(pct)}%</span>
        </td>
      </tr>
    `;
  }).join('');

  const c = household.counts;
  el.innerHTML = `
    <p class="muted small" style="margin-top:0">
      Daily household average (${formatCounts(c)})
      vs. <strong>${std.name}</strong> + WHO/NASEM age-band profiles.
    </p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Nutrient</th><th>Household Daily Avg</th><th>Household Target</th><th>Coverage</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderShoppingTab(active, household) {
  const el = document.getElementById('tab-shopping');
  const byAisle = {};
  for (const [id, qty] of Object.entries(active.quantities)) {
    const food = state.foodsById[id];
    const aisle = food.aisle || 'Other';
    if (!byAisle[aisle]) byAisle[aisle] = [];
    byAisle[aisle].push({ food, qty });
  }

  const sections = Object.entries(byAisle)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([aisle, items]) => {
      const listHtml = items
        .sort((a, b) => a.food.name.localeCompare(b.food.name))
        .map(({ food, qty }) => {
          const cost = getPrice(food) * qty;
          const checked = !!state.checkedItems[food.id];
          return `
            <label class="shop-item ${checked ? 'done' : ''}">
              <input type="checkbox" data-check-id="${food.id}" ${checked ? 'checked' : ''} />
              <span class="shop-name">${food.name}</span>
              <span class="shop-qty">${fmt(qty, 1)} × ${food.serving_label}</span>
              <span class="shop-cost">$${fmt(cost, 2)}</span>
            </label>
          `;
        })
        .join('');
      return `<div class="aisle-group"><h4>${aisle}</h4>${listHtml}</div>`;
    })
    .join('');

  const c = household.counts;
  el.innerHTML = `
    <div class="row-between" style="margin-bottom:0.75rem">
      <p class="muted small" style="margin:0">
        Exact LP weekly basket for <strong>${formatCounts(c)}</strong> · Total: <strong>$${fmt(active.weekTotals.cost, 2)}</strong>
      </p>
      <button class="btn-secondary" id="btn-clear-checks">Uncheck all</button>
    </div>
    ${sections}
  `;

  el.querySelectorAll('input[data-check-id]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      state.checkedItems[e.target.dataset.checkId] = e.target.checked;
      saveChecked();
      e.target.closest('.shop-item').classList.toggle('done', e.target.checked);
    });
  });

  document.getElementById('btn-clear-checks').addEventListener('click', () => {
    state.checkedItems = {};
    saveChecked();
    renderAll();
  });
}

function renderPricesTab() {
  const el = document.getElementById('tab-prices');
  const rows = state.foods
    .map((f) => {
      const price = getPrice(f);
      const isOverridden = typeof state.priceOverrides[f.id] === 'number';
      const algTag = f.allergens.length ? ` · <span class="muted">${f.allergens.join(', ')}</span>` : '';
      const fdc = f.fdc_id
        ? `<a href="https://fdc.nal.usda.gov/food-details/${f.fdc_id}/nutrients" target="_blank" rel="noopener">FDC #${f.fdc_id}</a>`
        : `<a href="https://fdc.nal.usda.gov/food-search?query=${encodeURIComponent(f.name)}" target="_blank" rel="noopener">FDC search</a>`;
      return `
        <tr>
          <td>
            <strong>${f.name}</strong>
            <div class="muted small">${f.serving_label} · ${fdc}${algTag}</div>
          </td>
          <td>
            <input type="number" step="0.05" min="0" class="price-input ${isOverridden ? 'overridden' : ''}"
              data-price-id="${f.id}" value="${price.toFixed(2)}" />
          </td>
          <td class="muted small">$${f.price_per_serving.toFixed(2)}</td>
        </tr>
      `;
    })
    .join('');

  el.innerHTML = `
    <div class="price-toolbar">
      <button class="btn-secondary" id="btn-export-prices">Export JSON</button>
      <label class="btn-secondary file-btn">
        Import JSON <input type="file" id="input-import-prices" accept=".json" hidden />
      </label>
      <button class="btn-secondary" id="btn-reset-prices">Reset defaults</button>
      <button class="btn-secondary" id="btn-live-fetch">Test live gov fetch()</button>
    </div>
    <div id="live-fetch-status" class="muted small" style="margin-bottom:0.75rem"></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Food (USDA FDC)</th><th>Your Price / Serving ($)</th><th>US Baseline</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;

  el.querySelectorAll('input[data-price-id]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const val = parseFloat(e.target.value);
      const id = e.target.dataset.priceId;
      if (!Number.isNaN(val) && val >= 0) {
        state.priceOverrides[id] = val;
        savePrices();
        renderAll();
      }
    });
  });

  document.getElementById('btn-reset-prices').addEventListener('click', () => {
    state.priceOverrides = {};
    savePrices();
    renderAll();
  });

  document.getElementById('btn-export-prices').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.priceOverrides, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nutribudget-local-prices.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('input-import-prices').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed && typeof parsed === 'object') {
          state.priceOverrides = parsed;
          savePrices();
          renderAll();
        }
      } catch (_) {
        alert('Invalid JSON price pack.');
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('btn-live-fetch').addEventListener('click', async () => {
    const status = document.getElementById('live-fetch-status');
    status.textContent = 'Testing browser fetch() against World Bank API (CORS-enabled)...';
    try {
      const resp = await fetch(
        'https://api.worldbank.org/v2/country/USA/indicator/FP.CPI.TOTL.ZG?format=json&per_page=1'
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const latest = data?.[1]?.[0];
      status.innerHTML = `Live browser <code>fetch()</code> succeeded (World Bank API: US CPI ${latest?.date}: <strong>${latest?.value?.toFixed(2)}%</strong>). BLS/USDA APIs block direct browser CORS, so baseline retail prices ship as static JSON and local edits save in <code>localStorage</code>.`;
    } catch (err) {
      status.textContent = `Live fetch blocked or offline (${err.message}). Using bundled baseline prices + local overrides.`;
    }
  });
}

function renderCitationsTab() {
  const el = document.getElementById('tab-citations');
  const budgetRows = state.budgets
    .map(
      (b) => `
      <li>
        <strong>${b.name}</strong> (~$${fmt(b.weekly_usd_adult, 2)}/wk/adult) — ${b.notes}
        <a href="${b.url}" target="_blank" rel="noopener">[source]</a>
      </li>
    `
    )
    .join('');

  const stdRows = Object.values(state.standards)
    .map(
      (s) => `
      <li>
        <strong>${s.name}</strong> — ${s.summary}
        ${s.citations.map((c) => `<a href="${c.url}" target="_blank" rel="noopener">[${c.label}]</a>`).join(' ')}
      </li>
    `
    )
    .join('');

  const cuisineRows = state.cuisines
    .map(
      (c) => `
      <li>
        <strong>${c.name}</strong> (${c.region}) — ${c.summary}
        ${(c.citations || []).map((x) => `<a href="${x.url}" target="_blank" rel="noopener">[${x.label}]</a>`).join(' ')}
      </li>
    `
    )
    .join('');

  const dietRows = state.dietPatterns
    .map(
      (d) => `
      <li>
        <strong>${d.name}</strong> — ${d.summary}
        <a href="${d.citation.url}" target="_blank" rel="noopener">[${d.citation.label}]</a>
      </li>
    `
    )
    .join('');

  el.innerHTML = `
    <h4>Solver Engine &amp; Monotonicity Guarantee</h4>
    <ul class="cite-list">
      <li><strong>HiGHS WASM LP Solver:</strong> Runs exact simplex linear programming in your browser. The main pass minimizes food cost subject to household nutrient floors/ceilings and food-group minimums. Allergen exclusions only remove foods, so a feasible restricted cost is always ≥ the unrestricted cost. If food-only targets cannot be met, a labelled minimum-shortfall fallback runs and the allergen premium is reported as n/a.</li>
      <li><strong>Continuous age bands:</strong> Toddler 1–3y, child 4–12y, teen 13–17y, adult 18–50y, older adult 51y+. Child 4–8y and 9–12y sub-bands use WHO/NASEM reference values; older adults raise calcium to 1,200 mg and vitamin D to 800 IU. Infants under 1 are out of scope because infant feeding needs medical guidance.</li>
      <li><strong>Optional profile details:</strong> Counts alone use band averages. Age re-buckets the profile and can refine child reference rows; age plus sex can raise iron floors; height, weight, and activity refine energy with documented fallbacks. No optional field is required. Complete adult age/height/weight uses the Mifflin–St Jeor resting-energy equation with standard activity multipliers; partial profiles use band- and weight-scaled estimates, and prefer-not-to-say/other uses a neutral mid-point offset. <a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noopener">[Mifflin–St Jeor 1990]</a></li>
    </ul>
    <h4>Nutrition Standards</h4>
    <ul class="cite-list">${stdRows}</ul>
    <h4>Cultural Meal-Planning Strategies</h4>
    <p class="muted small" style="margin-top:0">
      Each strategy is a 7-day template, not a prescription: it follows the region's public-health dietary pattern
      and anchors the LP basket in that cuisine's pantry. Local foods and prices remain editable.
    </p>
    <ul class="cite-list">${cuisineRows}</ul>
    <h4>Diet Pattern Preferences</h4>
    <ul class="cite-list">${dietRows}</ul>
    <h4>National Food-Budgetary Benchmarks</h4>
    <ul class="cite-list">${budgetRows}</ul>
    <h4>Least-Cost Diet &amp; Satiety Research</h4>
    <ul class="cite-list">
      <li><strong>Healthy Diet Basket (CoAHD, 2025):</strong> Tufts University / FAO / World Bank <a href="https://www.nature.com/articles/s43016-025-01177-0" target="_blank" rel="noopener">[Nature Food 2025]</a></li>
      <li><strong>Linear Programming &amp; Animal vs. Plant Cost (2024):</strong> <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC11345210/" target="_blank" rel="noopener">[PMC11345210]</a></li>
      <li><strong>Nutrient Data:</strong> <a href="https://fdc.nal.usda.gov/" target="_blank" rel="noopener">USDA FoodData Central</a> (CC0 public domain). Rows with an FDC number link to the exact record; cultural staples added for the cuisine templates use USDA-style per-serving estimates and link to FDC search.</li>
    </ul>
  `;
}

function renderHouseholdSummary() {
  const std = state.standards[state.prefs.standardId] || state.standards.convergence;
  const counts = countProfiles();
  const total = state.prefs.profiles.length;

  const chipWrap = document.getElementById('household-chips');
  if (chipWrap) {
    const bits = [`${total} ${total === 1 ? 'person' : 'people'}`];
    for (const band of [...BAND_ORDER].reverse()) {
      const n = counts[band];
      if (!n) continue;
      bits.push(`${n} ${n === 1 ? BAND_DEFS[band].short : BAND_DEFS[band].plural}`);
    }
    chipWrap.innerHTML = bits
      .map((x, i) => `<span class="chip ${i === 0 ? 'chip-total' : ''}">${x}</span>`)
      .join('');
  }

  const stepperWrap = document.getElementById('household-steppers');
  if (stepperWrap) {
    stepperWrap.innerHTML = BAND_ORDER.map((band) => {
      const b = BAND_DEFS[band];
      const n = counts[band];
      return `
        <div class="stepper">
          <span class="stepper-label">${b.plural} <span class="stepper-range">${b.range}</span></span>
          <button type="button" data-band="${band}" data-delta="-1" ${
            n === 0 || total === 1 ? 'disabled' : ''
          } aria-label="Remove ${b.short}">−</button>
          <strong class="stepper-value">${n}</strong>
          <button type="button" data-band="${band}" data-delta="1" aria-label="Add ${b.short}">+</button>
        </div>
      `;
    }).join('');
  }

  const basis = document.getElementById('household-basis');
  if (basis) {
    const people = state.prefs.profiles.map((p) => resolvePerson(p, std));
    const personalized = people.filter((r) => r.personalized).length;
    basis.textContent =
      personalized === 0
        ? `Using band averages for all ${total} ${total === 1 ? 'person' : 'people'}.`
        : `${personalized} of ${total} ${total === 1 ? 'person' : 'people'} personalized; the rest use band averages.`;
  }

  const toggle = document.getElementById('btn-toggle-profiles');
  if (toggle) {
    toggle.textContent = state.prefs.profilesOpen ? 'Hide details' : 'Customize people';
    toggle.setAttribute('aria-expanded', String(state.prefs.profilesOpen));
  }
  const panel = document.getElementById('profiles-panel');
  if (panel) panel.hidden = !state.prefs.profilesOpen;
}

function basisBadge(r) {
  const energyCustom = r.energyBasis !== 'Band average';
  const nutrientCustom = r.nutrientBasis !== 'Band average';
  if (energyCustom && nutrientCustom) return '<span class="badge badge-good">Personalized</span>';
  if (energyCustom || nutrientCustom) {
    return '<span class="badge badge-warn">Partly personalized</span>';
  }
  return '<span class="badge">Band average</span>';
}

function personBasisHtml(r) {
  const energyNote = r.energyBasis !== 'Band average' ? ` (${r.energyBasis})` : '';
  const nutrientNote =
    r.nutrientBasis !== 'Band average' && r.nutrientBasis !== r.energyBasis
      ? ` (${r.nutrientBasis})`
      : '';
  const iron = fmt(r.targets.iron_mg, Number.isInteger(r.targets.iron_mg) ? 0 : 1);
  return `
    ${basisBadge(r)}
    <span><strong>~${fmt(r.kcal)} kcal/day</strong>${energyNote}</span>
    <span>Iron ${iron} mg · Calcium ${fmt(r.targets.calcium_mg)} mg · Vit D ${fmt(r.targets.vitD_iu)} IU${nutrientNote}</span>
  `;
}

function renderProfiles() {
  const list = document.getElementById('profiles-list');
  if (!list) return;
  const std = state.standards[state.prefs.standardId] || state.standards.convergence;
  list.innerHTML = state.prefs.profiles
    .map((p, i) => {
      const d = p.details;
      const r = resolvePerson(p, std);
      const name = p.name || `Person ${i + 1}`;
      const avatarText = p.name ? p.name.slice(0, 1).toUpperCase() : String(i + 1);
      const hasDetails = Boolean(
        d.age || d.height || d.weight || d.sex !== 'prefer' || d.activity !== 'moderate'
      );
      return `
        <article class="person-card" data-profile-id="${escapeAttr(p.id)}">
          <div class="person-head">
            <div class="person-avatar" data-avatar>${escapeAttr(avatarText)}</div>
            <input class="person-name" data-field="name" placeholder="${escapeAttr(name)}" value="${escapeAttr(
              p.name
            )}" aria-label="Person name" />
            <select class="person-band" data-field="band" aria-label="Age band">
              ${BAND_ORDER.map(
                (band) =>
                  `<option value="${band}" ${p.band === band ? 'selected' : ''}>${BAND_DEFS[band].label} (${BAND_DEFS[band].range})</option>`
              ).join('')}
            </select>
            <button type="button" class="btn-secondary btn-small person-remove" data-remove ${
              state.prefs.profiles.length === 1 ? 'disabled' : ''
            }>Remove</button>
          </div>
          <div class="person-basis">${personBasisHtml(r)}</div>
          <details class="person-details" ${hasDetails ? 'open' : ''}>
            <summary>Add optional details</summary>
            <div class="detail-grid">
              <label>Age (years)
                <input type="number" min="1" max="120" inputmode="numeric" data-field="age" value="${escapeAttr(
                  d.age
                )}" placeholder="Band average" />
              </label>
              <label>Sex
                <select data-field="sex">
                  ${[
                    ['prefer', 'Prefer not to say'],
                    ['female', 'Female'],
                    ['male', 'Male'],
                    ['other', 'Other'],
                  ]
                    .map(
                      ([value, label]) =>
                        `<option value="${value}" ${d.sex === value ? 'selected' : ''}>${label}</option>`
                    )
                    .join('')}
                </select>
              </label>
              <label>Height (cm)
                <input type="number" min="0" max="250" inputmode="decimal" data-field="height" value="${escapeAttr(
                  d.height
                )}" placeholder="Band average" />
              </label>
              <label>Weight (kg)
                <input type="number" min="0" max="300" inputmode="decimal" data-field="weight" value="${escapeAttr(
                  d.weight
                )}" placeholder="Band average" />
              </label>
              <label>Activity
                <select data-field="activity">
                  ${Object.entries(ACTIVITY)
                    .map(
                      ([value, a]) =>
                        `<option value="${value}" ${d.activity === value ? 'selected' : ''}>${a.label}</option>`
                    )
                    .join('')}
                </select>
              </label>
            </div>
            <div class="detail-foot">
              <span>Every field is optional. Clear a field to return to the band average.</span>
              <button type="button" class="btn-secondary btn-small" data-clear>Use averages</button>
            </div>
          </details>
        </article>
      `;
    })
    .join('');
}

function renderCardBasis(card, person) {
  const std = state.standards[state.prefs.standardId] || state.standards.convergence;
  const basis = card.querySelector('.person-basis');
  if (basis) basis.innerHTML = personBasisHtml(resolvePerson(person, std));
}

function refreshProfileBases() {
  document.querySelectorAll('.person-card').forEach((card) => {
    const person = state.prefs.profiles.find((p) => p.id === card.dataset.profileId);
    if (person) renderCardBasis(card, person);
  });
}

let profileRenderTimer = null;
function scheduleProfileRender() {
  clearTimeout(profileRenderTimer);
  profileRenderTimer = setTimeout(() => {
    renderAll();
    renderHouseholdSummary();
  }, 220);
}

function addPerson(band = 'adult') {
  state.prefs.profiles.push(makeProfile(band));
  savePrefs();
  renderHouseholdSummary();
  if (state.prefs.profilesOpen) renderProfiles();
  renderAll();
}

function removePerson(id) {
  if (state.prefs.profiles.length <= 1) return;
  state.prefs.profiles = state.prefs.profiles.filter((p) => p.id !== id);
  savePrefs();
  renderHouseholdSummary();
  if (state.prefs.profilesOpen) renderProfiles();
  renderAll();
}

function removeLastBand(band) {
  if (state.prefs.profiles.length <= 1) return;
  for (let i = state.prefs.profiles.length - 1; i >= 0; i--) {
    if (state.prefs.profiles[i].band === band) {
      state.prefs.profiles.splice(i, 1);
      savePrefs();
      renderHouseholdSummary();
      if (state.prefs.profilesOpen) renderProfiles();
      renderAll();
      return;
    }
  }
}

function resetProfile(id) {
  const person = state.prefs.profiles.find((p) => p.id === id);
  if (!person) return;
  person.details = { age: '', sex: 'prefer', height: '', weight: '', activity: 'moderate' };
  savePrefs();
  renderHouseholdSummary();
  if (state.prefs.profilesOpen) renderProfiles();
  renderAll();
}

function toggleProfilesView() {
  state.prefs.profilesOpen = !state.prefs.profilesOpen;
  savePrefs();
  renderHouseholdSummary();
  if (state.prefs.profilesOpen) renderProfiles();
}

function handleProfileField(card, target, commit = false) {
  const person = state.prefs.profiles.find((p) => p.id === card.dataset.profileId);
  if (!person) return;
  const field = target.dataset.field;
  if (!field) return;

  if (field === 'name') {
    person.name = target.value;
    const avatar = card.querySelector('[data-avatar]');
    const index = state.prefs.profiles.findIndex((p) => p.id === person.id) + 1;
    if (avatar) avatar.textContent = person.name ? person.name.slice(0, 1).toUpperCase() : String(index);
    savePrefs();
    renderHouseholdSummary();
    return;
  }

  if (field === 'band') {
    person.band = target.value;
    savePrefs();
    renderHouseholdSummary();
    renderCardBasis(card, person);
    scheduleProfileRender();
    return;
  }

  if (field in person.details) {
    if (field === 'age') {
      const rawAge = Number.parseFloat(target.value);
      if (commit && target.value !== '' && Number.isFinite(rawAge) && rawAge < 1) {
        person.details.age = '';
        target.value = '';
        savePrefs();
        renderHouseholdSummary();
        renderCardBasis(card, person);
        scheduleProfileRender();
        return;
      }
    }
    person.details[field] = target.value;
    if (field === 'age') {
      const age = profileNum(target.value);
      if (commit && age !== null) {
        const autoBand =
          age <= 3 ? 'toddler'
            : age <= 12 ? 'child'
            : age <= 17 ? 'teen'
            : age <= 50 ? 'adult'
            : 'older';
        if (person.band !== autoBand) {
          person.band = autoBand;
          const bandSelect = card.querySelector('[data-field="band"]');
          if (bandSelect) bandSelect.value = autoBand;
        }
      }
    }
    savePrefs();
    renderHouseholdSummary();
    renderCardBasis(card, person);
    scheduleProfileRender();
  }
}

function wireControls() {
  const stdSel = document.getElementById('select-standard');
  stdSel.innerHTML = Object.values(state.standards)
    .map((s) => `<option value="${s.id}">${s.name.replace(' (Default)', '')}</option>`)
    .join('');
  stdSel.value = state.prefs.standardId;
  stdSel.addEventListener('change', (e) => {
    state.prefs.standardId = e.target.value;
    savePrefs();
    renderHouseholdSummary();
    if (state.prefs.profilesOpen) refreshProfileBases();
    renderAll();
  });

  const budSel = document.getElementById('select-budget');
  budSel.innerHTML = state.budgets
    .map((b) => `<option value="${b.id}">${b.name} ($${b.weekly_usd_adult.toFixed(0)}/wk)</option>`)
    .join('');
  budSel.value = state.prefs.budgetId;
  budSel.addEventListener('change', (e) => { state.prefs.budgetId = e.target.value; savePrefs(); renderAll(); });

  const dietSel = document.getElementById('select-diet');
  dietSel.innerHTML = state.dietPatterns
    .map((d) => `<option value="${d.id}">${d.name}</option>`)
    .join('');
  if (!state.dietPatterns.some((d) => d.id === state.prefs.dietPattern)) {
    state.prefs.dietPattern = state.dietPatterns[0]?.id || 'omnivore';
  }
  dietSel.value = state.prefs.dietPattern;
  dietSel.addEventListener('change', (e) => {
    state.prefs.dietPattern = e.target.value;
    savePrefs();
    renderAll();
  });

  const cuisineSel = document.getElementById('select-cuisine');
  cuisineSel.innerHTML = state.cuisines
    .map((c) => `<option value="${c.id}">${c.name}</option>`)
    .join('');
  if (!state.cuisines.some((c) => c.id === state.prefs.cuisineId)) {
    state.prefs.cuisineId = state.cuisines[0]?.id || 'western';
  }
  cuisineSel.value = state.prefs.cuisineId;
  cuisineSel.addEventListener('change', (e) => {
    state.prefs.cuisineId = e.target.value;
    savePrefs();
    renderAll();
  });

  const steppers = document.getElementById('household-steppers');
  steppers.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-band]');
    if (!btn) return;
    const band = btn.dataset.band;
    if (btn.dataset.delta === '1') addPerson(band);
    else removeLastBand(band);
  });

  const profilesList = document.getElementById('profiles-list');
  profilesList.addEventListener('input', (e) => {
    const card = e.target.closest('.person-card');
    if (card) handleProfileField(card, e.target, false);
  });
  profilesList.addEventListener('change', (e) => {
    const card = e.target.closest('.person-card');
    if (card) handleProfileField(card, e.target, true);
  });
  profilesList.addEventListener('click', (e) => {
    const card = e.target.closest('.person-card');
    if (!card) return;
    const id = card.dataset.profileId;
    if (e.target.closest('[data-remove]')) removePerson(id);
    if (e.target.closest('[data-clear]')) resetProfile(id);
  });

  document.getElementById('btn-toggle-profiles').addEventListener('click', toggleProfilesView);
  document.getElementById('btn-add-person').addEventListener('click', () => addPerson('adult'));

  renderHouseholdSummary();
  if (state.prefs.profilesOpen) renderProfiles();
  savePrefs();

  const winterCb = document.getElementById('check-winter');
  winterCb.checked = state.prefs.winterVitD;
  winterCb.addEventListener('change', (e) => { state.prefs.winterVitD = e.target.checked; savePrefs(); renderAll(); });

  const chipWrap = document.getElementById('allergen-chips');
  chipWrap.innerHTML = state.allergens
    .map((a) => {
      const active = state.prefs.excludedAllergens.includes(a.id);
      return `<button type="button" class="chip ${active ? 'active' : ''}" data-allergen="${a.id}">${a.name}</button>`;
    })
    .join('');

  chipWrap.querySelectorAll('.chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.allergen;
      const idx = state.prefs.excludedAllergens.indexOf(id);
      if (idx >= 0) state.prefs.excludedAllergens.splice(idx, 1);
      else state.prefs.excludedAllergens.push(id);
      btn.classList.toggle('active');
      savePrefs();
      renderAll();
    });
  });

  const avoidList = document.getElementById('avoid-foods-list');
  const avoidFilter = document.getElementById('filter-avoid-foods');
  const avoidCount = document.getElementById('avoid-count');
  const clearAvoid = document.getElementById('btn-clear-avoid');
  state.prefs.excludedFoods = state.prefs.excludedFoods.filter((id) => state.foodsById[id]);
  const byAisle = {};
  for (const f of [...state.foods].sort((a, b) => a.name.localeCompare(b.name))) {
    const aisle = f.aisle || 'Other';
    (byAisle[aisle] ||= []).push(f);
  }
  avoidList.innerHTML = Object.entries(byAisle)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([aisle, foods]) => `
        <fieldset class="avoid-group" data-aisle="${aisle}">
          <legend>${aisle}</legend>
          <div class="avoid-items">
            ${foods
              .map(
                (f) => `
                  <label class="avoid-item" data-search="${(f.name + ' ' + aisle).toLowerCase()}">
                    <input type="checkbox" value="${f.id}" ${state.prefs.excludedFoods.includes(f.id) ? 'checked' : ''} />
                    <span>${f.name}</span>
                  </label>
                `
              )
              .join('')}
          </div>
        </fieldset>
      `
    )
    .join('');

  const syncAvoidCount = () => {
    const n = state.prefs.excludedFoods.length;
    avoidCount.textContent = `${n} selected`;
    clearAvoid.disabled = n === 0;
  };
  syncAvoidCount();

  avoidList.addEventListener('change', (e) => {
    if (!(e.target instanceof HTMLInputElement) || e.target.type !== 'checkbox') return;
    const id = e.target.value;
    const set = new Set(state.prefs.excludedFoods);
    if (e.target.checked) set.add(id);
    else set.delete(id);
    state.prefs.excludedFoods = [...set];
    savePrefs();
    syncAvoidCount();
    renderAll();
  });

  clearAvoid.addEventListener('click', () => {
    state.prefs.excludedFoods = [];
    avoidList.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
    savePrefs();
    syncAvoidCount();
    renderAll();
  });

  avoidFilter.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    avoidList.querySelectorAll('.avoid-group').forEach((group) => {
      let visible = 0;
      group.querySelectorAll('.avoid-item').forEach((item) => {
        const match = !q || item.dataset.search.includes(q);
        item.classList.toggle('hidden', !match);
        if (match) visible++;
      });
      group.classList.toggle('hidden', visible === 0);
    });
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.hidden = p.id !== `tab-${state.activeTab}`;
      });
    });
  });
}

async function init() {
  loadSavedState();
  const [foods, standards, allergens, budgets, cuisines, dietPatterns, highs] = await Promise.all([
    fetch('./data/foods.json').then((r) => r.json()),
    fetch('./data/standards.json').then((r) => r.json()),
    fetch('./data/allergens.json').then((r) => r.json()),
    fetch('./data/budgets.json').then((r) => r.json()),
    fetch('./data/cuisines.json').then((r) => r.json()),
    fetch('./data/diet-patterns.json').then((r) => r.json()),
    window.Module({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/highs@1.8.0/build/${file}`,
    }),
  ]);
  state.foods = foods;
  state.foodsById = Object.fromEntries(foods.map((f) => [f.id, f]));
  state.standards = standards;
  state.allergens = allergens;
  state.budgets = budgets;
  state.cuisines = cuisines;
  state.dietPatterns = dietPatterns;
  state.highs = highs;

  document.getElementById('solver-badge').textContent = 'HiGHS WASM LP';
  wireControls();
  renderAll();
}

init().catch((err) => {
  document.getElementById('solver-badge').textContent = 'Load error';
  document.getElementById('watch-alerts').innerHTML = `<div class="alert alert-warn"><strong>Failed to initialize planner:</strong> ${err.message}</div>`;
});
