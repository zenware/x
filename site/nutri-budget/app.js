/* NutriBudget v0 — Client-Side Least-Cost Nutrition & Theme-Week Planner
 * Zero backend. Runs 100% in the browser on GitHub Pages.
 */

const STORAGE_KEYS = {
  prefs: 'nutribudget_v0_prefs',
  prices: 'nutribudget_v0_prices',
  checked: 'nutribudget_v0_checked',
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

const THEME_WEEK = [
  {
    day: 'Monday',
    theme: 'Meatless Monday',
    desc: 'Cheapest fibre + iron + folate anchor',
    meals: {
      breakfast: [['oats_gf'], ['greek_yogurt', 'fortified_oat_milk'], ['berries', 'banana'], ['flax_ground']],
      lunch: [['chickpeas', 'black_beans'], ['spinach', 'cabbage'], ['brown_rice', 'quinoa'], ['evoo']],
      dinner: [['lentils', 'black_beans'], ['brown_rice', 'russet_potato'], ['spinach', 'broccoli'], ['pepitas', 'sunflower_seeds'], ['evoo']],
      snack: [['orange', 'apple'], ['kefir_milk', 'fortified_oat_milk'], ['iodized_salt']],
    },
  },
  {
    day: 'Tuesday',
    theme: 'Taco Tuesday',
    desc: 'Naturally GF corn masa + beans + cabbage slaw',
    meals: {
      breakfast: [['eggs', 'tofu_firm', 'chickpeas'], ['russet_potato', 'oats_gf'], ['spinach', 'bell_pepper']],
      lunch: [['lentils', 'chickpeas'], ['cabbage', 'broccoli'], ['sweet_potato', 'brown_rice'], ['evoo']],
      dinner: [['corn_tortillas', 'brown_rice'], ['black_beans', 'lentils'], ['chicken_thigh', 'lean_beef', 'tofu_firm', 'chickpeas'], ['cabbage', 'bell_pepper'], ['avocado']],
      snack: [['banana', 'apple'], ['greek_yogurt', 'fortified_oat_milk'], ['sunflower_seeds', 'almonds', 'pepitas'], ['iodized_salt']],
    },
  },
  {
    day: 'Wednesday',
    theme: 'Fish Wednesday',
    desc: 'Weekly winter Vitamin D + EPA/DHA omega-3 anchor',
    meals: {
      breakfast: [['oats_gf'], ['kefir_milk', 'fortified_oat_milk'], ['berries', 'orange'], ['flax_ground']],
      lunch: [['sardines', 'mussels_canned', 'eggs', 'chickpeas'], ['quinoa', 'brown_rice', 'whole_wheat_pasta'], ['spinach', 'cabbage'], ['evoo']],
      dinner: [['salmon_wild', 'sardines', 'mussels_canned', 'mushrooms_uv'], ['sweet_potato', 'russet_potato'], ['broccoli', 'spinach'], ['evoo']],
      snack: [['apple', 'orange'], ['pepitas', 'sunflower_seeds', 'peanuts'], ['iodized_salt']],
    },
  },
  {
    day: 'Thursday',
    theme: 'Soup / Stew Thursday',
    desc: 'High-volume, low energy-density satiety pot',
    meals: {
      breakfast: [['greek_yogurt', 'fortified_oat_milk'], ['oats_gf'], ['banana', 'berries'], ['sunflower_seeds', 'almonds']],
      lunch: [['black_beans', 'lentils'], ['corn_tortillas', 'brown_rice'], ['bell_pepper', 'cabbage'], ['avocado']],
      dinner: [['chicken_thigh', 'chicken_breast', 'lentils'], ['chickpeas', 'black_beans'], ['russet_potato', 'sweet_potato'], ['carrots'], ['spinach', 'cabbage'], ['evoo']],
      snack: [['orange', 'apple'], ['kefir_milk', 'fortified_oat_milk'], ['iodized_salt']],
    },
  },
  {
    day: 'Friday',
    theme: 'Stir-Fry / Bowl Friday',
    desc: 'Fast vegetable clear-out over whole grain',
    meals: {
      breakfast: [['eggs', 'tofu_firm', 'oats_gf'], ['berries', 'orange'], ['greek_yogurt', 'fortified_oat_milk'], ['flax_ground']],
      lunch: [['sardines', 'salmon_wild', 'chicken_breast', 'chickpeas'], ['brown_rice', 'quinoa'], ['carrots', 'spinach'], ['evoo']],
      dinner: [['lean_beef', 'chicken_breast', 'tofu_firm', 'black_beans'], ['brown_rice', 'quinoa'], ['broccoli'], ['bell_pepper'], ['mushrooms_uv', 'carrots'], ['pepitas', 'tahini', 'sunflower_seeds'], ['evoo']],
      snack: [['banana', 'apple'], ['iodized_salt']],
    },
  },
  {
    day: 'Saturday',
    theme: 'Sheet-Pan Saturday',
    desc: 'One oven pass: bone-in poultry/meat + roots + brassicas',
    meals: {
      breakfast: [['oats_gf'], ['kefir_milk', 'fortified_oat_milk'], ['berries', 'banana'], ['almonds', 'sunflower_seeds', 'pepitas']],
      lunch: [['mussels_canned', 'sardines', 'lentils', 'black_beans'], ['russet_potato', 'quinoa'], ['cabbage', 'spinach'], ['evoo']],
      dinner: [['chicken_thigh', 'lean_beef', 'chickpeas'], ['sweet_potato', 'russet_potato'], ['broccoli', 'cabbage'], ['carrots'], ['evoo']],
      snack: [['orange', 'apple'], ['greek_yogurt', 'fortified_oat_milk'], ['iodized_salt']],
    },
  },
  {
    day: 'Sunday',
    theme: 'Frittata / Clean-Out Sunday',
    desc: 'Zero food waste: clears aging produce + high choline/iron',
    meals: {
      breakfast: [['greek_yogurt', 'fortified_oat_milk'], ['oats_gf'], ['apple', 'berries'], ['flax_ground']],
      lunch: [['black_beans', 'chickpeas'], ['brown_rice', 'corn_tortillas'], ['avocado'], ['bell_pepper', 'cabbage']],
      dinner: [['eggs', 'tofu_firm', 'chickpeas'], ['mushrooms_uv', 'broccoli'], ['spinach'], ['russet_potato', 'sweet_potato'], ['evoo']],
      snack: [['banana', 'orange'], ['sunflower_seeds', 'pepitas', 'peanuts'], ['kefir_milk', 'fortified_oat_milk'], ['iodized_salt']],
    },
  },
];

const state = {
  foods: [],
  foodsById: {},
  standards: {},
  allergens: [],
  budgets: [],
  prefs: {
    standardId: 'convergence',
    budgetId: 'usda_thrifty',
    adults: 1,
    winterVitD: true,
    excludedAllergens: ['gluten'],
    mode: 'balanced', // 'cheapest' | 'balanced'
  },
  priceOverrides: {},
  checkedItems: {},
  activeTab: 'plan',
};

function loadSavedState() {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEYS.prefs) || 'null');
    if (p && typeof p === 'object') Object.assign(state.prefs, p);
    const pr = JSON.parse(localStorage.getItem(STORAGE_KEYS.prices) || 'null');
    if (pr && typeof pr === 'object') state.priceOverrides = pr;
    const ch = JSON.parse(localStorage.getItem(STORAGE_KEYS.checked) || 'null');
    if (ch && typeof ch === 'object') state.checkedItems = ch;
  } catch (_) {}
}

function savePrefs() {
  localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(state.prefs));
}
function savePrices() {
  localStorage.setItem(STORAGE_KEYS.prices, JSON.stringify(state.priceOverrides));
}
function saveChecked() {
  localStorage.setItem(STORAGE_KEYS.checked, JSON.stringify(state.checkedItems));
}

function getPrice(food) {
  const override = state.priceOverrides[food.id];
  return typeof override === 'number' && override >= 0 ? override : food.price_per_serving;
}

function isAllowed(food) {
  return !food.allergens.some((a) => state.prefs.excludedAllergens.includes(a));
}

function getWatchedNutrients() {
  const watched = new Set();
  for (const a of state.allergens) {
    if (state.prefs.excludedAllergens.includes(a.id)) {
      a.watch_nutrients.forEach((n) => watched.add(n));
    }
  }
  if (state.prefs.winterVitD) watched.add('vitD_iu');
  return watched;
}

function pickBestCandidate(candidateIds, watchedNutrients, stdTargets) {
  const eligible = candidateIds
    .map((id) => state.foodsById[id])
    .filter((f) => f && isAllowed(f));

  if (eligible.length === 0) return null;
  if (eligible.length === 1) return eligible[0];

  // Score each candidate: nutrient coverage per dollar (higher is better)
  let best = eligible[0];
  let bestScore = -Infinity;

  for (const f of eligible) {
    const price = Math.max(0.05, getPrice(f));
    let nutScore = 0;
    for (const m of NUTRIENT_META) {
      if (m.dir !== 'min') continue;
      const tgt = stdTargets[m.key] || 1;
      const frac = Math.min(1.0, (f[m.key] || 0) / tgt);
      const weight = watchedNutrients.has(m.key) ? 2.2 : 1.0;
      nutScore += frac * weight;
    }
    // Slight penalty for high energy density / sat fat
    const satPenalty = (f.sat_fat_g || 0) * 0.05;
    const score =
      state.prefs.mode === 'cheapest'
        ? (nutScore - satPenalty) / Math.pow(price, 1.35)
        : (nutScore - satPenalty) / Math.pow(price, 0.75);

    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

function solveWeek() {
  const std = state.standards[state.prefs.standardId] || state.standards.convergence;
  const watched = getWatchedNutrients();
  const days = [];
  const weekTotals = {
    cost: 0, kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, sat_fat_g: 0, fiber_g: 0,
    sodium_mg: 0, potassium_mg: 0, iron_mg: 0, calcium_mg: 0, zinc_mg: 0,
    vitD_iu: 0, folate_mcg: 0, b12_mcg: 0, vitE_mg: 0, vitC_mg: 0, iodine_mcg: 0, omega3_g: 0,
    grams: 0,
  };
  const shoppingMap = {};

  for (const tpl of THEME_WEEK) {
    const dayMeals = {};
    let dayKcal = 0;
    let dayCost = 0;
    let dayProtein = 0;
    let dayFiber = 0;

    for (const [mealName, slots] of Object.entries(tpl.meals)) {
      const picked = [];
      for (const slotCandidates of slots) {
        const food = pickBestCandidate(slotCandidates, watched, std.targets);
        if (!food) continue;
        picked.push(food);
        const price = getPrice(food);
        dayCost += price;
        dayKcal += food.kcal;
        dayProtein += food.protein_g;
        dayFiber += food.fiber_g;

        weekTotals.cost += price;
        weekTotals.grams += food.serving_g;
        for (const k of Object.keys(weekTotals)) {
          if (k === 'cost' || k === 'grams') continue;
          weekTotals[k] += food[k] || 0;
        }
        if (!shoppingMap[food.id]) {
          shoppingMap[food.id] = { food, servings: 0 };
        }
        shoppingMap[food.id].servings += 1;
      }
      dayMeals[mealName] = picked;
    }
    days.push({
      day: tpl.day,
      theme: tpl.theme,
      desc: tpl.desc,
      meals: dayMeals,
      kcal: dayKcal,
      cost: dayCost,
      protein_g: dayProtein,
      fiber_g: dayFiber,
    });
  }

  const dailyAvg = {};
  for (const [k, v] of Object.entries(weekTotals)) {
    dailyAvg[k] = v / 7;
  }
  dailyAvg.sat_fat_pct = dailyAvg.kcal > 0 ? ((dailyAvg.sat_fat_g * 9) / dailyAvg.kcal) * 100 : 0;
  dailyAvg.energy_density = dailyAvg.grams > 0 ? dailyAvg.kcal / dailyAvg.grams : 0;

  return { days, weekTotals, dailyAvg, shoppingList: Object.values(shoppingMap), std, watched };
}

function fmt(n, decimals = 0) {
  return Number(n).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function renderAll() {
  const result = solveWeek();
  const adults = Math.max(1, Number(state.prefs.adults) || 1);
  const budget = state.budgets.find((b) => b.id === state.prefs.budgetId) || state.budgets[0];
  const weeklyCostTotal = result.weekTotals.cost * adults;
  const budgetWeekly = budget.weekly_usd_adult * adults;
  const budgetDiff = weeklyCostTotal - budgetWeekly;

  // KPI strip
  document.getElementById('kpi-cost').textContent = `$${fmt(weeklyCostTotal, 2)}`;
  document.getElementById('kpi-cost-sub').textContent =
    `$${fmt(result.dailyAvg.cost, 2)}/day/adult · ${budgetDiff <= 0 ? `$${fmt(Math.abs(budgetDiff), 2)} under` : `$${fmt(budgetDiff, 2)} over`} ${budget.name.split('—')[1]?.trim() || budget.name}`;
  document.getElementById('kpi-cost-sub').className =
    'kpi-sub ' + (budgetDiff <= 0 ? 'good' : 'warn');

  document.getElementById('kpi-kcal').textContent = `${fmt(result.dailyAvg.kcal)} kcal`;
  document.getElementById('kpi-kcal-sub').textContent =
    `${fmt(result.dailyAvg.protein_g)}g pro · ${fmt(result.dailyAvg.fiber_g)}g fibre · ${fmt(result.dailyAvg.energy_density, 2)} kcal/g`;

  // Count how many standard targets are met
  let metCount = 0;
  const gaps = [];
  for (const m of NUTRIENT_META) {
    const val = result.dailyAvg[m.key];
    const tgt = result.std.targets[m.targetKey || m.key];
    const ok = m.dir === 'max' ? val <= tgt : val >= tgt * 0.95;
    if (ok) metCount++;
    else gaps.push({ ...m, val, tgt });
  }
  document.getElementById('kpi-score').textContent = `${metCount}/${NUTRIENT_META.length}`;
  document.getElementById('kpi-score-sub').textContent =
    gaps.length === 0 ? 'All tracked targets met' : `Watch: ${gaps.map((g) => g.label).join(', ')}`;
  document.getElementById('kpi-score-sub').className =
    'kpi-sub ' + (gaps.length <= 1 ? 'good' : 'warn');

  // Allergen & Winter Gap Callouts
  renderWatchAlerts(result, gaps);

  // Tab views
  renderPlanTab(result);
  renderNutrientsTab(result);
  renderShoppingTab(result, adults);
  renderPricesTab();
  renderCitationsTab(result);
}

function renderWatchAlerts(result, gaps) {
  const el = document.getElementById('watch-alerts');
  const activeAllergens = state.allergens.filter((a) =>
    state.prefs.excludedAllergens.includes(a.id)
  );
  const boxes = [];

  if (state.prefs.winterVitD) {
    const vitD = result.dailyAvg.vitD_iu;
    const tgt = result.std.targets.vitD_iu;
    boxes.push(`
      <div class="alert ${vitD >= tgt ? 'alert-good' : 'alert-warn'}">
        <strong>Winter Vitamin D (&gt;35°N, Oct–Mar):</strong>
        Weekly food average is <strong>${fmt(vitD)} IU/day</strong> vs. ${tgt} IU target.
        Cutaneous UVB synthesis is near zero in winter (Holick 2007); ${
          vitD >= tgt
            ? 'fatty fish + fortified dairy/mushrooms cover the floor.'
            : 'consider a 600–1,000 IU D3 supplement on non-fish days.'
        }
      </div>
    `);
  }

  for (const a of activeAllergens) {
    boxes.push(`
      <div class="alert alert-info">
        <strong>${a.name} avoided</strong>
        <span class="badge">${a.evidence} evidence</span> —
        Watch: <em>${a.watch_nutrients.map((k) => NUTRIENT_META.find((m) => m.key === k)?.label || k).join(', ')}</em>.
        ${a.mechanism}
        <a href="${a.citation.url}" target="_blank" rel="noopener">[source]</a>
      </div>
    `);
  }

  el.innerHTML = boxes.join('');
}

function renderPlanTab(result) {
  const el = document.getElementById('tab-plan');
  el.innerHTML = `
    <div class="week-grid">
      ${result.days
        .map(
          (d) => `
        <article class="day-card">
          <div class="day-head">
            <div>
              <h3>${d.day} · <span>${d.theme}</span></h3>
              <p class="muted small">${d.desc}</p>
            </div>
            <div class="day-meta">
              <strong>$${fmt(d.cost, 2)}</strong>
              <span>${fmt(d.kcal)} kcal · ${fmt(d.protein_g)}g P · ${fmt(d.fiber_g)}g F</span>
            </div>
          </div>
          <div class="meals-list">
            ${Object.entries(d.meals)
              .map(
                ([mealName, items]) => `
              <div class="meal-row">
                <span class="meal-label">${mealName}</span>
                <span class="meal-items">${items
                  .filter((f) => f.id !== 'iodized_salt')
                  .map((f) => `${f.name} <small class="muted">(${f.serving_label})</small>`)
                  .join(' + ')}</span>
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
  `;
}

function renderNutrientsTab(result) {
  const el = document.getElementById('tab-nutrients');
  const rows = NUTRIENT_META.map((m) => {
    const val = result.dailyAvg[m.key];
    const tgt = result.std.targets[m.targetKey || m.key];
    const pct = m.dir === 'max' ? (val / tgt) * 100 : (val / tgt) * 100;
    const isOk = m.dir === 'max' ? val <= tgt : val >= tgt * 0.95;
    const isWarn = !isOk && (m.dir === 'max' ? val <= tgt * 1.15 : val >= tgt * 0.75);
    const barClass = isOk ? 'bar-good' : isWarn ? 'bar-warn' : 'bar-bad';
    const watched = result.watched.has(m.key);
    return `
      <tr>
        <td>
          <strong>${m.label}</strong>
          ${watched ? '<span class="badge badge-watch">watch</span>' : ''}
          <div class="muted small">${m.layer}</div>
        </td>
        <td><strong>${fmt(val, m.unit === 'g' || m.unit === 'mg' && val < 20 ? 1 : 0)} ${m.unit}</strong></td>
        <td>${m.dir === 'max' ? '≤ ' : '≥ '}${fmt(tgt, tgt < 10 ? 1 : 0)} ${m.unit}</td>
        <td>
          <div class="bar-wrap"><div class="bar ${barClass}" style="width:${Math.min(100, pct)}%"></div></div>
          <span class="small muted">${fmt(pct)}%</span>
        </td>
      </tr>
    `;
  }).join('');

  el.innerHTML = `
    <p class="muted small" style="margin-top:0">
      7-day daily average per adult vs. <strong>${result.std.name}</strong>.
      ${result.std.summary}
    </p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Nutrient</th><th>Daily Avg</th><th>Target</th><th>Coverage</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderShoppingTab(result, adults) {
  const el = document.getElementById('tab-shopping');
  const byAisle = {};
  for (const entry of result.shoppingList) {
    const aisle = entry.food.aisle || 'Other';
    if (!byAisle[aisle]) byAisle[aisle] = [];
    byAisle[aisle].push(entry);
  }

  const sections = Object.entries(byAisle)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([aisle, items]) => {
      const listHtml = items
        .sort((a, b) => a.food.name.localeCompare(b.food.name))
        .map(({ food, servings }) => {
          const totalServings = servings * adults;
          const cost = getPrice(food) * totalServings;
          const checked = !!state.checkedItems[food.id];
          return `
            <label class="shop-item ${checked ? 'done' : ''}">
              <input type="checkbox" data-check-id="${food.id}" ${checked ? 'checked' : ''} />
              <span class="shop-name">${food.name}</span>
              <span class="shop-qty">${totalServings} × ${food.serving_label}</span>
              <span class="shop-cost">$${fmt(cost, 2)}</span>
            </label>
          `;
        })
        .join('');
      return `<div class="aisle-group"><h4>${aisle}</h4>${listHtml}</div>`;
    })
    .join('');

  el.innerHTML = `
    <div class="row-between" style="margin-bottom:0.75rem">
      <p class="muted small" style="margin:0">Scaled for <strong>${adults} adult${adults > 1 ? 's' : ''}</strong> · Ticks saved locally.</p>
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
      return `
        <tr>
          <td>
            <strong>${f.name}</strong>
            <div class="muted small">${f.serving_label} · <a href="https://fdc.nal.usda.gov/food-details/${f.fdc_id}/nutrients" target="_blank" rel="noopener">FDC #${f.fdc_id}</a></div>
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
      } catch (err) {
        alert('Invalid JSON price pack.');
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('btn-live-fetch').addEventListener('click', async () => {
    const status = document.getElementById('live-fetch-status');
    status.textContent = 'Testing browser fetch() against World Bank Food Prices API (CORS-enabled)...';
    try {
      const resp = await fetch(
        'https://api.worldbank.org/v2/country/USA/indicator/FP.CPI.TOTL.ZG?format=json&per_page=1'
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const latest = data?.[1]?.[0];
      status.innerHTML = `Live browser <code>fetch()</code> succeeded (World Bank API: US CPI inflation ${latest?.date}: <strong>${latest?.value?.toFixed(2)}%</strong>). Note: BLS/USDA APIs block direct browser CORS, so baseline retail prices ship as static JSON and your local overrides persist in <code>localStorage</code>.`;
    } catch (err) {
      status.textContent = `Live fetch blocked or offline (${err.message}). Using bundled baseline prices + your local overrides.`;
    }
  });
}

function renderCitationsTab(result) {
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

  el.innerHTML = `
    <h4>Active Nutrition Standard Citations</h4>
    <ul class="cite-list">${stdRows}</ul>
    <h4>National Food-Budgetary Benchmarks</h4>
    <ul class="cite-list">${budgetRows}</ul>
    <h4>Least-Cost Optimization &amp; Satiety Mechanisms</h4>
    <ul class="cite-list">
      <li><strong>Healthy Diet Basket (CoAHD, 2025):</strong> Tufts University / FAO / World Bank rank-order least-cost food-group basket across 170+ countries. <a href="https://www.nature.com/articles/s43016-025-01177-0" target="_blank" rel="noopener">[Nature Food 2025]</a></li>
      <li><strong>Linear Programming &amp; Animal vs. Plant Cost (2024):</strong> US &amp; NZ retail LP modeling of nutrient-adequate least-cost diets. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC11345210/" target="_blank" rel="noopener">[PMC11345210]</a></li>
      <li><strong>Satiety (Energy Density &amp; Eating Rate):</strong> Modern replacement for Holt 1995 Satiety Index — Hall et al. NIH ultra-processed RCT &amp; Rolls energy-density work; tracked here via kcal/g + natural fibre + protein.</li>
      <li><strong>Nutrient Data:</strong> All food rows link directly to <a href="https://fdc.nal.usda.gov/" target="_blank" rel="noopener">USDA FoodData Central</a> (CC0 public domain).</li>
    </ul>
  `;
}

function wireControls() {
  // Standards dropdown
  const stdSel = document.getElementById('select-standard');
  stdSel.innerHTML = Object.values(state.standards)
    .map((s) => `<option value="${s.id}">${s.name}</option>`)
    .join('');
  stdSel.value = state.prefs.standardId;
  stdSel.addEventListener('change', (e) => {
    state.prefs.standardId = e.target.value;
    savePrefs();
    renderAll();
  });

  // Budget dropdown
  const budSel = document.getElementById('select-budget');
  budSel.innerHTML = state.budgets
    .map((b) => `<option value="${b.id}">${b.name} ($${b.weekly_usd_adult.toFixed(0)}/wk)</option>`)
    .join('');
  budSel.value = state.prefs.budgetId;
  budSel.addEventListener('change', (e) => {
    state.prefs.budgetId = e.target.value;
    savePrefs();
    renderAll();
  });

  // Adults & mode & winter toggle
  const adultsInp = document.getElementById('input-adults');
  adultsInp.value = state.prefs.adults;
  adultsInp.addEventListener('change', (e) => {
    state.prefs.adults = Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1));
    savePrefs();
    renderAll();
  });

  const modeSel = document.getElementById('select-mode');
  modeSel.value = state.prefs.mode;
  modeSel.addEventListener('change', (e) => {
    state.prefs.mode = e.target.value;
    savePrefs();
    renderAll();
  });

  const winterCb = document.getElementById('check-winter');
  winterCb.checked = state.prefs.winterVitD;
  winterCb.addEventListener('change', (e) => {
    state.prefs.winterVitD = e.target.checked;
    savePrefs();
    renderAll();
  });

  // Allergen chips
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

  // Tabs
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
  const [foods, standards, allergens, budgets] = await Promise.all([
    fetch('./data/foods.json').then((r) => r.json()),
    fetch('./data/standards.json').then((r) => r.json()),
    fetch('./data/allergens.json').then((r) => r.json()),
    fetch('./data/budgets.json').then((r) => r.json()),
  ]);
  state.foods = foods;
  state.foodsById = Object.fromEntries(foods.map((f) => [f.id, f]));
  state.standards = standards;
  state.allergens = allergens;
  state.budgets = budgets;

  wireControls();
  renderAll();
}

init().catch((err) => {
  document.body.innerHTML = `<main style="padding:2rem"><h1>Failed to load NutriBudget</h1><pre>${err.message}</pre></main>`;
});
