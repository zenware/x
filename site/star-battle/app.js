/* Star Battle UI. Depends on core.js (StarBattleCore). */
(function () {
  "use strict";

  const C = window.StarBattleCore;
  const BUILD = "11";
  const STORAGE_KEY = "star-battle.v2";
  const SETTINGS_KEY = "star-battle.settings.v1";
  const CONFIGS = {
    "k1-easy": { id: "k1-easy", mode: 1, stars: 1, size: 6, difficulty: "easy", label: "Easy", maxLevel: 1, maxAttempts: 10000, timeBudgetMs: 3000 },
    "k1-medium": { id: "k1-medium", mode: 1, stars: 1, size: 8, difficulty: "medium", label: "Medium", maxLevel: 2, maxAttempts: 15000, timeBudgetMs: 6000 },
    "k1-hard": { id: "k1-hard", mode: 1, stars: 1, size: 10, difficulty: "hard", label: "Hard", maxLevel: 3, maxAttempts: 40000, timeBudgetMs: 10000 },
    "k2-easy": { id: "k2-easy", mode: 2, stars: 2, size: 8, difficulty: "easy", label: "Easy", maxLevel: 2, maxAttempts: 15000, timeBudgetMs: 6000 },
    "k2-medium": { id: "k2-medium", mode: 2, stars: 2, size: 9, difficulty: "medium", label: "Medium", maxLevel: 3, maxAttempts: 15000, timeBudgetMs: 6000 },
    "k2-hard": { id: "k2-hard", mode: 2, stars: 2, size: 10, difficulty: "hard", label: "Hard", maxLevel: 4, maxAttempts: 40000, timeBudgetMs: 15000 },
  };
  const DIFFICULTY_ORDER = ["easy", "medium", "hard"];
  const DEFAULT_CONFIG = CONFIGS["k2-easy"];
  const LEGACY_DIFFS = { easy: "k1-easy", classic: "k1-medium", tough: "k2-hard" };

  function configFor(mode, difficulty) {
    return CONFIGS[`k${mode}-${difficulty}`] || null;
  }

  function configsForMode(mode) {
    return DIFFICULTY_ORDER.map((difficulty) => configFor(mode, difficulty)).filter(Boolean);
  }

  function describeConfig(config) {
    return `${config.size}×${config.size} · ${config.stars}★ · ${config.label} · L${config.maxLevel}`;
  }
  const DEFAULT_SETTINGS = {
    autoNeighbors: true,
    autoLines: false,
    haptics: true,
    animations: true,
    regionColors: true,
    regionLabels: true,
    sound: false,
  };
  const MAX_HISTORY = 200;
  const PAINTS = [
    { value: 1, name: "Yellow", color: "#eab308" },
    { value: 2, name: "Green", color: "#22c55e" },
    { value: 3, name: "Blue", color: "#3b82f6" },
    { value: 4, name: "Pink", color: "#ec4899" },
    { value: 5, name: "Orange", color: "#f97316" },
    { value: 6, name: "Purple", color: "#a855f7" },
  ];

  const $ = (id) => document.getElementById(id);
  const els = {
    board: $("board"),
    rowCounts: $("rowCounts"),
    colCounts: $("colCounts"),
    loading: $("loading"),
    loadingText: $("loadingText"),
    winBanner: $("winBanner"),
    status: $("status"),
    verified: $("verified"),
    chipRows: $("chipRows"),
    chipCols: $("chipCols"),
    chipRegions: $("chipRegions"),
    modeSelect: $("modeSelect"),
    difficultySelect: $("difficultySelect"),
    newPuzzle: $("newPuzzle"),
    undo: $("undo"),
    redo: $("redo"),
    hint: $("hint"),
    clear: $("clear"),
    paintTool: $("paintTool"),
    paintBar: $("paintBar"),
    paintPalette: $("paintPalette"),
    paintDone: $("paintDone"),
    settingsBtn: $("settingsBtn"),
    settingsDialog: $("settingsDialog"),
    settingsClose: $("settingsClose"),
    optAutoNeighbors: $("optAutoNeighbors"),
    optAutoLines: $("optAutoLines"),
    optHaptics: $("optHaptics"),
    optAnimations: $("optAnimations"),
    optRegionColors: $("optRegionColors"),
    optRegionLabels: $("optRegionLabels"),
    optSound: $("optSound"),
    buildInfo: $("buildInfo"),
  };

  const state = {
    diff: DEFAULT_CONFIG,
    puzzle: null,
    marks: null,
    auto: null,
    paint: null,
    history: [],
    redo: [],
    tool: "play",
    paintColor: 1,
    settings: Object.assign({}, DEFAULT_SETTINGS),
    loading: false,
    focusIndex: 0,
    stroke: null,
    lastPointerAt: 0,
    run: { hints: 0, autoLinesUsed: false, celebrated: false },
    suppressCelebration: false,
    prevBad: null,
    prevRowCounts: null,
    prevColCounts: null,
    prevRowsDone: null,
    prevColsDone: null,
    prevRegsDone: null,
  };

  const QUEUE_KEY = "star-battle.queue.v1";
  const QUEUE_TARGET = 2;
  const queues = Object.create(null);
  for (const id of Object.keys(CONFIGS)) queues[id] = [];
  let backgroundsRunning = false;
  let backgroundConfigId = null;
  let backgroundCooldown = new Map();
  let interactiveTask = null;
  let interactiveToken = 0;
  let workerSeq = 0;
  let workerBroken = false;
  let swRegistration = null;
  let audioContext = null;
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return Object.assign({}, DEFAULT_SETTINGS);
      const data = JSON.parse(raw);
      return {
        autoNeighbors: data.autoNeighbors !== false,
        autoLines: data.autoLines === true,
        haptics: data.haptics !== false,
        animations: data.animations !== false,
        regionColors: data.regionColors !== false,
        regionLabels: data.regionLabels !== false,
        sound: data.sound === true,
      };
    } catch (err) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (err) {
      /* Private mode / no storage. */
    }
  }

  function syncSettingsUI() {
    els.optAutoNeighbors.checked = state.settings.autoNeighbors;
    els.optAutoLines.checked = state.settings.autoLines;
    els.optHaptics.checked = state.settings.haptics;
    els.optAnimations.checked = state.settings.animations;
    els.optRegionColors.checked = state.settings.regionColors;
    els.optRegionLabels.checked = state.settings.regionLabels;
    els.optSound.checked = state.settings.sound;
  }

  function juiceEnabled() {
    return state.settings.animations && !reduceMotion;
  }

  function applyDisplaySettings() {
    if (!els.board) return;
    els.board.classList.toggle("no-region-colors", !state.settings.regionColors);
    els.board.classList.toggle("no-region-labels", !state.settings.regionLabels);
    document.body.classList.toggle("no-motion", !juiceEnabled());
  }

  function haptic(pattern) {
    if (!state.settings.haptics) return;
    if (typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(pattern == null ? 8 : pattern);
      } catch (err) {
        /* Ignore unsupported vibration. */
      }
    }
  }

  function ensureAudio() {
    if (!state.settings.sound) return null;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!audioContext) audioContext = new AudioCtor();
    if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
    return audioContext;
  }

  function tone(frequency, duration, delay, type, volume) {
    const ctx = audioContext;
    if (!ctx) return;
    const start = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume || 0.03, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  function playSound(kind) {
    if (!state.settings.sound) return;
    if (!ensureAudio()) return;
    if (kind === "x") tone(900, 0.035, 0, "square", 0.018);
    else if (kind === "star") {
      tone(660, 0.07, 0, "sine", 0.032);
      tone(990, 0.09, 0.045, "sine", 0.026);
    } else if (kind === "erase") tone(420, 0.05, 0, "triangle", 0.018);
    else if (kind === "conflict") {
      tone(180, 0.16, 0, "sawtooth", 0.03);
      tone(140, 0.18, 0.05, "sawtooth", 0.025);
    } else if (kind === "line") {
      tone(523, 0.08, 0, "sine", 0.026);
      tone(659, 0.1, 0.06, "sine", 0.022);
    } else if (kind === "paint") tone(700, 0.025, 0, "sine", 0.012);
    else if (kind === "hint") {
      tone(740, 0.06, 0, "sine", 0.022);
      tone(988, 0.08, 0.04, "sine", 0.018);
    } else if (kind === "win") {
      [523, 659, 784, 1046].forEach((freq, i) => tone(freq, 0.32, i * 0.09, "triangle", 0.04));
    }
  }

  function animateGlyph(idx, kind) {
    if (!juiceEnabled()) return;
    const cell = els.board.children[idx];
    if (!cell) return;
    const glyph = cell.querySelector(".glyph");
    if (!glyph) return;
    if (kind === "star") {
      glyph.animate(
        [
          { transform: "scale(0.55)", opacity: 0.2 },
          { transform: "scale(1.12)", opacity: 1, offset: 0.65 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 280, easing: "cubic-bezier(0.2, 1.4, 0.4, 1)" }
      );
    } else if (kind === "x") {
      glyph.animate(
        [
          { transform: "scale(0.6)", opacity: 0 },
          { transform: "scale(1)", opacity: 0.72 },
        ],
        { duration: 150, easing: "ease-out" }
      );
    } else if (kind === "clear") {
      glyph.animate([{ opacity: 0.8 }, { opacity: 0 }], { duration: 100, easing: "ease-out" });
    }
  }

  function shakeCell(idx) {
    if (!juiceEnabled()) return;
    const cell = els.board.children[idx];
    if (!cell) return;
    cell.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(-2px)" },
        { transform: "translateX(2px)" },
        { transform: "translateX(-1px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 220, easing: "ease-in-out" }
    );
  }

  function pulseElement(el) {
    if (!juiceEnabled() || !el) return;
    el.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.22)" },
        { transform: "scale(1)" },
      ],
      { duration: 220, easing: "ease-out" }
    );
  }

  function flashCells(indices) {
    if (!juiceEnabled()) return;
    for (const idx of indices) {
      const cell = els.board.children[idx];
      if (!cell) continue;
      cell.classList.remove("flash");
      void cell.offsetWidth;
      cell.classList.add("flash");
      setTimeout(() => cell.classList.remove("flash"), 520);
    }
  }

  function flashRow(row) {
    const size = state.puzzle.size;
    const cells = [];
    for (let c = 0; c < size; c++) cells.push(row * size + c);
    flashCells(cells);
  }

  function flashCol(col) {
    const size = state.puzzle.size;
    const cells = [];
    for (let r = 0; r < size; r++) cells.push(r * size + col);
    flashCells(cells);
  }

  function flashRegion(region) {
    const cells = [];
    for (let idx = 0; idx < state.puzzle.regions.length; idx++) {
      if (state.puzzle.regions[idx] === region) cells.push(idx);
    }
    flashCells(cells);
  }

  function tapRipple(cell, clientX, clientY) {
    if (!juiceEnabled() || !cell) return;
    const rect = cell.getBoundingClientRect();
    const x = clientX == null ? rect.width / 2 : clientX - rect.left;
    const y = clientY == null ? rect.height / 2 : clientY - rect.top;
    const ripple = document.createElement("span");
    ripple.className = "tap-ripple";
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    cell.appendChild(ripple);
    const animation = ripple.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.3)", opacity: 0.5 },
        { transform: "translate(-50%, -50%) scale(2.2)", opacity: 0 },
      ],
      { duration: 360, easing: "ease-out" }
    );
    const remove = () => ripple.remove();
    animation.onfinish = remove;
    animation.oncancel = remove;
  }

  function animateDealIn() {
    if (!juiceEnabled()) return;
    const cells = els.board.children;
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      cell.animate(
        [
          { opacity: 0, transform: "scale(0.94)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        { duration: 220, delay: Math.min(idx * 5, 180), easing: "ease-out" }
      );
    }
  }

  function triggerConfetti() {
    if (!juiceEnabled()) return;
    const area = els.board.parentElement;
    if (!area) return;
    const canvas = document.createElement("canvas");
    canvas.className = "confetti-canvas";
    area.appendChild(canvas);
    const rect = area.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      return;
    }
    ctx.scale(dpr, dpr);
    const colors = ["#fbbf24", "#60a5fa", "#34d399", "#f472b6", "#a78bfa", "#f97316"];
    const particles = Array.from({ length: 70 }, () => ({
      x: rect.width / 2 + (Math.random() - 0.5) * 40,
      y: rect.height / 2 + (Math.random() - 0.5) * 40,
      vx: (Math.random() - 0.5) * 5.5,
      vy: -(2.5 + Math.random() * 4),
      size: 2 + Math.random() * 4,
      rotation: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.35,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
    const started = performance.now();
    function frame(now) {
      const elapsed = now - started;
      if (elapsed > 1400) {
        canvas.remove();
        return;
      }
      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.globalAlpha = Math.max(0, 1 - elapsed / 1400);
      for (const particle of particles) {
        particle.vy += 0.09;
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.rotation += particle.spin;
        ctx.save();
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.rotation);
        ctx.fillStyle = particle.color;
        ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size * 0.62);
        ctx.restore();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function celebrateWin(perfect) {
    haptic([12, 35, 12, 35, 30]);
    playSound("win");
    if (!juiceEnabled()) return;
    els.board.animate(
      [
        { boxShadow: "0 0 0 0 rgba(52, 211, 153, 0)" },
        { boxShadow: "0 0 0 8px rgba(52, 211, 153, 0.28)" },
        { boxShadow: "0 0 0 0 rgba(52, 211, 153, 0)" },
      ],
      { duration: 900, easing: "ease-out" }
    );
    const stars = [...els.board.querySelectorAll('.cell[data-mark="star"]')];
    stars.forEach((cell, i) => {
      const glyph = cell.querySelector(".glyph");
      if (!glyph) return;
      glyph.animate(
        [
          { transform: "scale(0.7)", opacity: 0.4 },
          { transform: "scale(1.18)", opacity: 1, offset: 0.5 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 420, delay: i * 30, easing: "cubic-bezier(0.2, 1.4, 0.4, 1)" }
      );
    });
    if (perfect) triggerConfetti();
  }

  function syncDifficultyOptions(mode, selected) {
    els.difficultySelect.innerHTML = "";
    for (const config of configsForMode(mode)) {
      const option = document.createElement("option");
      option.value = config.difficulty;
      option.textContent = `${config.label} · ${config.size}×${config.size} · L${config.maxLevel}`;
      els.difficultySelect.appendChild(option);
    }
    els.difficultySelect.value = selected;
  }

  function setSelectedDiff(diff) {
    state.diff = diff;
    els.modeSelect.value = String(diff.mode);
    syncDifficultyOptions(diff.mode, diff.difficulty);
  }

  function setVerified(puzzle) {
    if (!puzzle) {
      els.verified.textContent = "Generating…";
      els.verified.className = "badge";
      els.verified.title = "";
    } else if (puzzle.unique && puzzle.deduction) {
      els.verified.textContent = "No-guess ✓";
      els.verified.className = "badge ok";
      els.verified.title = `Verified: one solution, solved without branching by ${puzzle.deduction.pack.toUpperCase()} rules (highest rule level used: ${puzzle.deduction.level}).`;
    } else if (puzzle.unique) {
      els.verified.textContent = "Unique ✓";
      els.verified.className = "badge ok";
      els.verified.title = "Verified: this puzzle has exactly one valid solution. Logic certification is unavailable for this saved puzzle.";
    } else {
      els.verified.textContent = "Multiple solutions";
      els.verified.className = "badge warn";
      els.verified.title = "This generated board has more than one valid solution. Hints are disabled.";
    }
    if (puzzle) pulseElement(els.verified);
  }

  function setLoading(on, diff) {
    state.loading = on;
    els.loading.hidden = !on;
    if (on) {
      const d = diff || state.diff;
      finishStroke();
      setTool("play");
      els.loadingText.textContent = `Building ${describeConfig(d)}…`;
      els.status.textContent = `Generating ${describeConfig(d)}…`;
      els.status.className = "";
      els.winBanner.hidden = true;
      els.board.classList.remove("solved");
      setVerified(null);
    }
    updateControls();
  }

  function updateControls() {
    const hasPuzzle = !!state.puzzle;
    const disabled = state.loading || !hasPuzzle;
    els.modeSelect.disabled = false;
    els.difficultySelect.disabled = false;
    els.newPuzzle.disabled = state.loading;
    els.undo.disabled = disabled || state.history.length === 0;
    els.redo.disabled = disabled || state.redo.length === 0;
    els.clear.disabled = disabled || !hasAnyMarks();
    els.hint.disabled = disabled || !state.puzzle.unique || !els.winBanner.hidden;
    els.hint.title = hasPuzzle && !state.puzzle.unique ? "Hints need a puzzle with a unique solution" : "";
    els.paintTool.disabled = disabled;
    for (const swatch of els.paintPalette.querySelectorAll("button")) swatch.disabled = disabled;
  }

  function hasAnyMarks() {
    if (!state.marks) return false;
    for (let i = 0; i < state.marks.length; i++) if (state.marks[i] !== C.EMPTY) return true;
    return false;
  }

  function optionsFor(config) {
    return {
      size: config.size,
      stars: config.stars,
      seed: C.randomSeed(),
      maxAttempts: config.maxAttempts,
      timeBudgetMs: config.timeBudgetMs,
      maxLevel: config.maxLevel,
      allowFallback: false,
    };
  }

  function serializePuzzle(puzzle) {
    return {
      size: puzzle.size,
      stars: puzzle.stars,
      regions: Array.from(puzzle.regions),
      solution: Array.from(puzzle.solution),
      unique: puzzle.unique,
      seed: puzzle.seed,
      deduction: puzzle.deduction || null,
    };
  }

  function saveQueues() {
    const payload = { build: BUILD, queues: {} };
    for (const [id, list] of Object.entries(queues)) {
      payload.queues[id] = list.map(serializePuzzle);
    }
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(payload));
    } catch (err) {
      /* Storage can be unavailable in private mode. */
    }
  }

  function loadQueues() {
    let raw;
    try {
      raw = localStorage.getItem(QUEUE_KEY);
    } catch (err) {
      return;
    }
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      if (data.build !== BUILD || !data.queues) return;
      for (const [id, list] of Object.entries(data.queues)) {
        const config = CONFIGS[id];
        if (!config || !Array.isArray(list)) continue;
        for (const entry of list.slice(0, QUEUE_TARGET)) {
          const puzzle = normalizePuzzle(entry);
          if (!puzzle || !puzzle.unique || !puzzle.deduction) continue;
          if (puzzle.size !== config.size || puzzle.stars !== config.stars) continue;
          queues[id].push(puzzle);
        }
      }
    } catch (err) {
      /* Ignore a corrupt queue. */
    }
  }

  function addToQueue(config, rawPuzzle) {
    const puzzle = normalizePuzzle(rawPuzzle);
    if (!puzzle || !puzzle.unique || !puzzle.deduction) return false;
    if (puzzle.size !== config.size || puzzle.stars !== config.stars) return false;
    if (queues[config.id].length >= QUEUE_TARGET) return false;
    queues[config.id].push(puzzle);
    saveQueues();
    return true;
  }

  function takeFromQueue(config) {
    const list = queues[config.id];
    if (!list || !list.length) return null;
    const puzzle = list.shift();
    saveQueues();
    return puzzle;
  }

  function queueNeeds(config) {
    if (backgroundConfigId === config.id) return false;
    if (interactiveTask && interactiveTask.config.id === config.id) return false;
    if ((backgroundCooldown.get(config.id) || 0) > Date.now()) return false;
    return queues[config.id].length < QUEUE_TARGET;
  }

  function nextBackgroundConfig() {
    const order = [];
    const add = (config) => {
      if (config && order.indexOf(config) === -1) order.push(config);
    };
    add(state.diff);
    for (const config of configsForMode(state.diff.mode)) add(config);
    for (const config of Object.values(CONFIGS)) add(config);
    return order.find(queueNeeds) || null;
  }

  function runBackground() {
    if (backgroundsRunning || workerBroken) return;
    if (document.visibilityState === "hidden") return;
    backgroundsRunning = true;

    (async () => {
      try {
        while (document.visibilityState !== "hidden") {
          const config = nextBackgroundConfig();
          if (!config) break;
          backgroundConfigId = config.id;
          try {
            const puzzle = await startWorkerTask(optionsFor(config)).promise;
            addToQueue(config, puzzle);
          } catch (err) {
            backgroundCooldown.set(config.id, Date.now() + 60000);
          }
          backgroundConfigId = null;
          saveQueues();
          if (workerBroken) break;
        }
      } finally {
        backgroundConfigId = null;
        backgroundsRunning = false;
      }
    })();
  }

  function startLocalTask(options) {
    const promise = new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          const generator = window.StarBattleDeduction || C;
          const puzzle = generator.generatePuzzle(options);
          if (puzzle) resolve(puzzle);
          else reject(new Error("No certified puzzle"));
        } catch (err) {
          reject(err);
        }
      }, 20);
    });
    return { promise };
  }

  function startWorkerTask(options, onProgress) {
    if (workerBroken) return startLocalTask(options);
    let worker;
    try {
      worker = new Worker("./worker.js");
    } catch (err) {
      workerBroken = true;
      return startLocalTask(options);
    }

    const id = ++workerSeq;
    let settled = false;
    let resolveFn;
    let rejectFn;
    const promise = new Promise((resolve, reject) => {
      resolveFn = resolve;
      rejectFn = reject;
    });

    function finish(callback) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        worker.terminate();
      } catch (err) {
        /* Ignore. */
      }
      callback();
    }

    const timer = setTimeout(
      () => finish(() => rejectFn(new Error("Worker timed out"))),
      (options.timeBudgetMs || 10000) + 12000
    );

    worker.onmessage = (event) => {
      const data = event.data || {};
      if (data.id !== id) return;
      if (data.progress) {
        if (onProgress) onProgress(data.progress);
        return;
      }
      finish(() => {
        if (data.puzzle) resolveFn(data.puzzle);
        else rejectFn(new Error(data.error || "No certified puzzle"));
      });
    };
    worker.onerror = () => finish(() => rejectFn(new Error("Worker failed")));
    worker.onmessageerror = () => finish(() => rejectFn(new Error("Worker message failed")));
    try {
      worker.postMessage({ id, options });
    } catch (err) {
      finish(() => rejectFn(err));
    }

    return { promise };
  }

  function detachInteractive() {
    if (!interactiveTask) return;
    interactiveTask = null;
    interactiveToken++;
  }

  function showGenerationFailure() {
    setLoading(false);
    els.status.textContent = "Could not certify a puzzle. Try another difficulty or press New.";
    els.status.className = "bad";
    els.verified.textContent = "Generation failed";
    els.verified.className = "badge warn";
    updateControls();
    runBackground();
  }

  function startNewPuzzle(config) {
    setSelectedDiff(config);

    const queued = takeFromQueue(config);
    if (queued) {
      detachInteractive();
      applyPuzzle(queued, config, null);
      runBackground();
      return;
    }

    detachInteractive();
    setLoading(true, config);
    const token = ++interactiveToken;
    const task = startWorkerTask(optionsFor(config));
    interactiveTask = { token, config, task };

    task.promise
      .then((puzzle) => {
        if (!interactiveTask || interactiveTask.token !== token) {
          addToQueue(config, puzzle);
          runBackground();
          return;
        }
        interactiveTask = null;
        applyPuzzle(puzzle, config, null);
        runBackground();
      })
      .catch(() => {
        if (!interactiveTask || interactiveTask.token !== token) return;
        interactiveTask = null;
        showGenerationFailure();
      });
  }

  function normalizePuzzle(puzzle) {
    if (!puzzle) return null;
    const size = Number(puzzle.size);
    const stars = Number(puzzle.stars);
    if (!Number.isInteger(size) || !Number.isInteger(stars)) return null;
    const total = size * size;
    const regions = puzzle.regions instanceof Int16Array ? puzzle.regions : Int16Array.from(puzzle.regions || []);
    const solution = puzzle.solution instanceof Int16Array ? puzzle.solution : Int16Array.from(puzzle.solution || []);
    if (regions.length !== total || solution.length !== size * stars) return null;
    if (solution.some((cell) => cell < 0 || cell >= total)) return null;
    const used = new Set(regions);
    if (used.size !== size) return null;
    for (const reg of used) if (!Number.isInteger(reg) || reg < 0 || reg >= size) return null;
    return {
      size,
      stars,
      regions,
      solution,
      unique: puzzle.unique !== false,
      seed: puzzle.seed == null ? 0 : puzzle.seed >>> 0,
      deduction: puzzle.deduction || null,
    };
  }

  function applyPuzzle(rawPuzzle, diff, saved) {
    const puzzle = normalizePuzzle(rawPuzzle);
    if (!puzzle) {
      setLoading(false);
      els.status.textContent = "Generated puzzle was invalid. Try again.";
      els.status.className = "bad";
      return;
    }
    setSelectedDiff(diff || DEFAULT_CONFIG);
    state.puzzle = puzzle;
    const total = puzzle.size * puzzle.size;
    state.marks = saved && saved.marks ? Uint8Array.from(saved.marks) : new Uint8Array(total);
    state.auto = saved && saved.auto ? Uint8Array.from(saved.auto) : new Uint8Array(total);
    state.paint = saved && saved.paint ? Uint8Array.from(saved.paint) : new Uint8Array(total);
    if (state.marks.length !== total) state.marks = new Uint8Array(total);
    if (state.auto.length !== total) state.auto = new Uint8Array(total);
    if (state.paint.length !== total) state.paint = new Uint8Array(total);
    state.history = [];
    state.redo = [];
    state.focusIndex = 0;
    state.stroke = null;
    state.run = { hints: 0, autoLinesUsed: !!state.settings.autoLines, celebrated: false };
    state.suppressCelebration = true;
    state.prevBad = new Uint8Array(total);
    state.prevRowCounts = new Uint8Array(puzzle.size);
    state.prevColCounts = new Uint8Array(puzzle.size);
    state.prevRowsDone = new Uint8Array(puzzle.size);
    state.prevColsDone = new Uint8Array(puzzle.size);
    state.prevRegsDone = new Uint8Array(puzzle.size);
    setTool("play");
    setLoading(false);
    setVerified(puzzle);
    const oldConfetti = els.board.parentElement && els.board.parentElement.querySelector(".confetti-canvas");
    if (oldConfetti) oldConfetti.remove();
    buildBoard();
    applyDisplaySettings();
    render();
    state.suppressCelebration = false;
    animateDealIn();
    save();
    updateControls();
  }

  function hueFor(region) {
    const offset = state.puzzle && state.puzzle.seed ? state.puzzle.seed % 360 : 0;
    return Math.round((offset + region * 137.508) % 360);
  }

  function regionLabel(region) {
    return String.fromCharCode(65 + (region % 26));
  }

  function buildBoard() {
    const { size, stars, regions } = state.puzzle;
    els.board.innerHTML = "";
    els.board.style.setProperty("--n", String(size));
    els.board.dataset.size = String(size);
    els.rowCounts.innerHTML = "";
    els.rowCounts.style.setProperty("--n", String(size));
    els.colCounts.innerHTML = "";
    els.colCounts.style.setProperty("--n", String(size));
    els.board.setAttribute(
      "aria-label",
      `Star Battle ${size} by ${size}, ${stars} star${stars === 1 ? "" : "s"} per row, column and region`
    );

    for (let i = 0; i < size; i++) {
      const row = document.createElement("span");
      row.className = "count";
      els.rowCounts.appendChild(row);
      const col = document.createElement("span");
      col.className = "count";
      els.colCounts.appendChild(col);
    }

    const firstCell = new Set();
    const seenRegions = new Set();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        const reg = regions[idx];
        if (!seenRegions.has(reg)) {
          seenRegions.add(reg);
          firstCell.add(idx);
        }
      }
    }

    const frag = document.createDocumentFragment();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        const reg = regions[idx];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cell";
        btn.dataset.index = String(idx);
        btn.dataset.region = String(reg);
        btn.setAttribute("role", "gridcell");
        btn.style.setProperty("--hue", String(hueFor(reg)));
        btn.tabIndex = idx === state.focusIndex ? 0 : -1;
        if (r > 0 && regions[idx - size] !== reg) btn.classList.add("et");
        if (c > 0 && regions[idx - 1] !== reg) btn.classList.add("el");

        const glyph = document.createElement("span");
        glyph.className = "glyph";
        glyph.setAttribute("aria-hidden", "true");
        btn.appendChild(glyph);

        if (firstCell.has(idx)) {
          const tag = document.createElement("span");
          tag.className = "region-tag";
          tag.textContent = regionLabel(reg);
          tag.setAttribute("aria-hidden", "true");
          btn.appendChild(tag);
        }

        btn.addEventListener("focus", () => setFocusIndex(idx));
        btn.addEventListener("keydown", (event) => onCellKeydown(event, idx));
        frag.appendChild(btn);
      }
    }
    els.board.appendChild(frag);
    updateBoardMode();
  }

  function setFocusIndex(idx) {
    if (state.focusIndex === idx) return;
    state.focusIndex = idx;
    for (let i = 0; i < els.board.children.length; i++) {
      els.board.children[i].tabIndex = i === idx ? 0 : -1;
    }
  }

  function onCellKeydown(event, idx) {
    if (!state.puzzle) return;
    const size = state.puzzle.size;
    const row = Math.floor(idx / size);
    const col = idx % size;
    let target = -1;
    if (event.key === "ArrowUp" && row > 0) target = idx - size;
    else if (event.key === "ArrowDown" && row < size - 1) target = idx + size;
    else if (event.key === "ArrowLeft" && col > 0) target = idx - 1;
    else if (event.key === "ArrowRight" && col < size - 1) target = idx + 1;
    else if (event.key === "Home") target = row * size;
    else if (event.key === "End") target = row * size + size - 1;
    if (target >= 0) {
      event.preventDefault();
      state.focusIndex = target;
      const cell = els.board.children[target];
      cell.tabIndex = 0;
      els.board.children[idx].tabIndex = -1;
      cell.focus();
    }
  }

  function snapshot() {
    return {
      marks: state.marks.slice(),
      auto: state.auto.slice(),
      paint: state.paint.slice(),
    };
  }

  function restore(snap) {
    state.marks = snap.marks.slice();
    state.auto = snap.auto.slice();
    state.paint = snap.paint.slice();
  }

  function commitSnapshot(snap) {
    state.history.push(snap);
    if (state.history.length > MAX_HISTORY) state.history.shift();
    state.redo.length = 0;
  }

  function applyAutoMarks() {
    const { size, stars, regions } = state.puzzle;
    const total = size * size;
    const desired = new Uint8Array(total);
    const rowCount = new Uint8Array(size);
    const colCount = new Uint8Array(size);
    const regCount = new Uint8Array(size);
    const starsCells = [];

    for (let i = 0; i < total; i++) {
      if (state.marks[i] !== C.STAR) continue;
      starsCells.push(i);
      rowCount[Math.floor(i / size)]++;
      colCount[i % size]++;
      regCount[regions[i]]++;
    }

    if (state.settings.autoNeighbors) {
      for (const cell of starsCells) {
        const r = Math.floor(cell / size);
        const c = cell % size;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
            const idx = nr * size + nc;
            if (state.marks[idx] !== C.STAR) desired[idx] = 1;
          }
        }
      }
    }

    if (state.settings.autoLines) {
      for (let r = 0; r < size; r++) {
        if (rowCount[r] !== stars) continue;
        for (let c = 0; c < size; c++) {
          const idx = r * size + c;
          if (state.marks[idx] !== C.STAR) desired[idx] = 1;
        }
      }
      for (let c = 0; c < size; c++) {
        if (colCount[c] !== stars) continue;
        for (let r = 0; r < size; r++) {
          const idx = r * size + c;
          if (state.marks[idx] !== C.STAR) desired[idx] = 1;
        }
      }
      for (let g = 0; g < size; g++) {
        if (regCount[g] !== stars) continue;
        for (let idx = 0; idx < total; idx++) {
          if (regions[idx] === g && state.marks[idx] !== C.STAR) desired[idx] = 1;
        }
      }
    }

    let changed = false;
    for (let idx = 0; idx < total; idx++) {
      if (state.marks[idx] === C.STAR) {
        state.auto[idx] = 0;
        continue;
      }
      if (desired[idx]) {
        if (state.marks[idx] === C.EMPTY) {
          state.marks[idx] = C.MARK;
          state.auto[idx] = 1;
          changed = true;
        }
      } else if (state.auto[idx]) {
        if (state.marks[idx] === C.MARK) {
          state.marks[idx] = C.EMPTY;
          changed = true;
        }
        state.auto[idx] = 0;
      }
    }
    return changed;
  }

  function nextMark(mark) {
    return mark === C.EMPTY ? C.MARK : mark === C.MARK ? C.STAR : C.EMPTY;
  }

  function setMark(idx, value) {
    state.marks[idx] = value;
    state.auto[idx] = 0;
    applyAutoMarks();
  }

  function cycleCell(idx) {
    if (!state.puzzle) return;
    const next = nextMark(state.marks[idx]);
    const snap = snapshot();
    setMark(idx, next);
    commitSnapshot(snap);
    haptic(next === C.STAR ? [8, 25, 12] : next === C.MARK ? 5 : 3);
    playSound(next === C.STAR ? "star" : next === C.MARK ? "x" : "erase");
    render();
    animateGlyph(idx, next === C.STAR ? "star" : next === C.MARK ? "x" : "clear");
    save();
  }

  function processStrokePoint(clientX, clientY, stroke) {
    const el = document.elementFromPoint(clientX, clientY);
    const cell = el && el.closest ? el.closest(".cell") : null;
    if (!cell || !els.board.contains(cell)) return;
    const idx = Number(cell.dataset.index);
    if (stroke.kind === "paint") {
      paintAt(idx, stroke.value);
      return;
    }
    if (idx === stroke.startIdx) return;
    if (state.marks[idx] !== C.EMPTY) return;
    state.marks[idx] = C.MARK;
    state.auto[idx] = 0;
    stroke.changed = true;
    render();
    animateGlyph(idx, "x");
  }

  function paintValueFor(idx) {
    if (state.paintColor === 0) return 0;
    return state.paint[idx] === state.paintColor ? 0 : state.paintColor;
  }

  function paintAt(idx, value) {
    if (state.paint[idx] === value) return;
    state.paint[idx] = value;
    if (state.stroke) state.stroke.changed = true;
    paintCellVisual(idx);
  }

  function paintOne(idx) {
    const value = paintValueFor(idx);
    if (state.paint[idx] === value) return;
    const snap = snapshot();
    state.paint[idx] = value;
    commitSnapshot(snap);
    haptic(4);
    playSound("paint");
    render();
    save();
  }

  function finishStroke() {
    const stroke = state.stroke;
    if (!stroke) return;
    state.stroke = null;
    if (stroke.changed) {
      commitSnapshot(stroke.snapshot);
      save();
    }
  }

  function undo() {
    finishStroke();
    if (!state.history.length) return;
    state.redo.push(snapshot());
    restore(state.history.pop());
    render();
    save();
  }

  function redo() {
    finishStroke();
    if (!state.redo.length) return;
    state.history.push(snapshot());
    if (state.history.length > MAX_HISTORY) state.history.shift();
    restore(state.redo.pop());
    render();
    save();
  }

  function clearBoard() {
    if (!state.marks) return;
    const snap = snapshot();
    let changed = false;
    for (let i = 0; i < state.marks.length; i++) {
      if (state.marks[i] !== C.EMPTY) {
        state.marks[i] = C.EMPTY;
        state.auto[i] = 0;
        changed = true;
      }
    }
    if (!changed) return;
    commitSnapshot(snap);
    haptic([10, 30, 10]);
    playSound("erase");
    render();
    save();
  }

  function hint() {
    if (!state.puzzle || !state.puzzle.unique) return;
    if (!els.winBanner.hidden) return;
    const { solution, size, stars } = state.puzzle;
    const solutionSet = new Set(solution);
    let wrong = -1;
    for (let i = 0; i < state.marks.length; i++) {
      if (state.marks[i] === C.STAR && !solutionSet.has(i)) {
        wrong = i;
        break;
      }
    }
    if (wrong >= 0) {
      state.run.hints++;
      const snap = snapshot();
      state.marks[wrong] = C.MARK;
      state.auto[wrong] = 0;
      applyAutoMarks();
      commitSnapshot(snap);
      haptic(6);
      playSound("x");
      render();
      animateGlyph(wrong, "x");
      save();
      if (els.winBanner.hidden) {
        els.status.textContent = "Hint: removed an invalid star.";
        els.status.className = "";
      }
      return;
    }

    let wrongMark = -1;
    for (const cell of solution) {
      if (state.marks[cell] === C.MARK) {
        wrongMark = cell;
        break;
      }
    }
    if (wrongMark >= 0) {
      state.run.hints++;
      const snap = snapshot();
      state.marks[wrongMark] = C.EMPTY;
      state.auto[wrongMark] = 0;
      applyAutoMarks();
      commitSnapshot(snap);
      haptic(4);
      playSound("erase");
      render();
      animateGlyph(wrongMark, "clear");
      save();
      if (els.winBanner.hidden) {
        els.status.textContent = "Hint: cleared an incorrect ×.";
        els.status.className = "";
      }
      return;
    }

    const rowStars = new Uint8Array(size);
    for (let i = 0; i < state.marks.length; i++) {
      if (state.marks[i] === C.STAR) rowStars[Math.floor(i / size)]++;
    }
    let pick = -1;
    let best = Infinity;
    for (const cell of solution) {
      if (state.marks[cell] === C.STAR) continue;
      const row = Math.floor(cell / size);
      if (rowStars[row] < best) {
        best = rowStars[row];
        pick = cell;
      }
    }
    if (pick < 0) {
      els.status.textContent = `Hint: all ${stars * size} solution stars are already placed.`;
      return;
    }
    state.run.hints++;
    const snap = snapshot();
    state.marks[pick] = C.STAR;
    state.auto[pick] = 0;
    applyAutoMarks();
    commitSnapshot(snap);
    haptic([8, 25, 12]);
    playSound("star");
    render();
    animateGlyph(pick, "star");
    save();
    if (els.winBanner.hidden) els.status.textContent = "Hint: one star revealed.";
  }

  function analyze() {
    const { size, stars, regions } = state.puzzle;
    const marks = state.marks;
    const total = size * size;
    const rowCount = new Uint8Array(size);
    const colCount = new Uint8Array(size);
    const regCount = new Uint8Array(size);
    const starCells = [];

    for (let i = 0; i < total; i++) {
      if (marks[i] !== C.STAR) continue;
      starCells.push(i);
      rowCount[Math.floor(i / size)]++;
      colCount[i % size]++;
      regCount[regions[i]]++;
    }

    const bad = new Uint8Array(total);
    let rowOver = false;
    let colOver = false;
    let regOver = false;
    for (let r = 0; r < size; r++) {
      if (rowCount[r] <= stars) continue;
      rowOver = true;
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (marks[idx] === C.STAR) bad[idx] = 1;
      }
    }
    for (let c = 0; c < size; c++) {
      if (colCount[c] <= stars) continue;
      colOver = true;
      for (let r = 0; r < size; r++) {
        const idx = r * size + c;
        if (marks[idx] === C.STAR) bad[idx] = 1;
      }
    }
    for (let g = 0; g < size; g++) {
      if (regCount[g] <= stars) continue;
      regOver = true;
      for (let i = 0; i < total; i++) {
        if (regions[i] === g && marks[i] === C.STAR) bad[i] = 1;
      }
    }

    let adjacency = false;
    for (const cell of starCells) {
      const r = Math.floor(cell / size);
      const c = cell % size;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
          const other = nr * size + nc;
          if (marks[other] === C.STAR) {
            adjacency = true;
            bad[cell] = 1;
            bad[other] = 1;
          }
        }
      }
    }

    let rowsDone = 0;
    let colsDone = 0;
    let regsDone = 0;
    for (let i = 0; i < size; i++) {
      if (rowCount[i] === stars) rowsDone++;
      if (colCount[i] === stars) colsDone++;
      if (regCount[i] === stars) regsDone++;
    }

    const win =
      !rowOver &&
      !colOver &&
      !regOver &&
      !adjacency &&
      rowsDone === size &&
      colsDone === size &&
      regsDone === size;
    return {
      rowCount,
      colCount,
      regCount,
      bad,
      rowOver,
      colOver,
      regOver,
      adjacency,
      rowsDone,
      colsDone,
      regsDone,
      win,
    };
  }

  function paintName(value) {
    if (!value) return "";
    const paint = PAINTS[value - 1];
    return paint ? paint.name.toLowerCase() : "";
  }

  function cellLabel(idx) {
    const { size, regions } = state.puzzle;
    const r = Math.floor(idx / size);
    const c = idx % size;
    const mark = state.marks[idx];
    const status = mark === C.STAR ? "star" : mark === C.MARK ? "ruled out" : "empty";
    const paint = paintName(state.paint[idx]);
    return `Row ${r + 1}, column ${c + 1}, region ${regionLabel(regions[idx])}, ${status}${paint ? `, painted ${paint}` : ""}`;
  }

  function paintCellVisual(idx) {
    const cell = els.board.children[idx];
    if (!cell) return;
    const value = state.paint[idx];
    if (value) {
      cell.dataset.paint = String(value);
      cell.style.setProperty("--paint", PAINTS[value - 1].color);
    } else {
      delete cell.dataset.paint;
      cell.style.removeProperty("--paint");
    }
    cell.setAttribute("aria-label", cellLabel(idx));
  }

  function render() {
    if (!state.puzzle) return;
    const analysis = analyze();
    const { size, stars } = state.puzzle;
    const cells = els.board.children;
    const suppress = state.suppressCelebration;
    const newBad = [];

    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      const mark = state.marks[idx];
      const glyph = cell.querySelector(".glyph");
      if (glyph) glyph.textContent = mark === C.STAR ? "★" : mark === C.MARK ? "×" : "";
      cell.dataset.mark = mark === C.STAR ? "star" : mark === C.MARK ? "x" : "";
      if (mark === C.MARK && state.auto[idx]) cell.dataset.auto = "1";
      else delete cell.dataset.auto;
      cell.classList.toggle("conflict", analysis.bad[idx] === 1);
      if (!suppress && analysis.bad[idx] && (!state.prevBad || !state.prevBad[idx])) newBad.push(idx);
      paintCellVisual(idx);
    }

    let completed = false;
    for (let i = 0; i < size; i++) {
      const rowEl = els.rowCounts.children[i];
      rowEl.textContent = String(analysis.rowCount[i]);
      rowEl.className =
        "count" + (analysis.rowCount[i] === stars ? " done" : analysis.rowCount[i] > stars ? " over" : "");
      if (!suppress && state.prevRowCounts && state.prevRowCounts[i] !== analysis.rowCount[i]) pulseElement(rowEl);

      const colEl = els.colCounts.children[i];
      colEl.textContent = String(analysis.colCount[i]);
      colEl.className =
        "count" + (analysis.colCount[i] === stars ? " done" : analysis.colCount[i] > stars ? " over" : "");
      if (!suppress && state.prevColCounts && state.prevColCounts[i] !== analysis.colCount[i]) pulseElement(colEl);

      if (state.prevRowsDone && state.prevColsDone && state.prevRegsDone) {
        if (analysis.rowCount[i] === stars) {
          if (!state.prevRowsDone[i]) {
            state.prevRowsDone[i] = 1;
            if (!suppress) {
              flashRow(i);
              completed = true;
            }
          }
        } else {
          state.prevRowsDone[i] = 0;
        }

        if (analysis.colCount[i] === stars) {
          if (!state.prevColsDone[i]) {
            state.prevColsDone[i] = 1;
            if (!suppress) {
              flashCol(i);
              completed = true;
            }
          }
        } else {
          state.prevColsDone[i] = 0;
        }

        if (analysis.regCount[i] === stars) {
          if (!state.prevRegsDone[i]) {
            state.prevRegsDone[i] = 1;
            if (!suppress) {
              flashRegion(i);
              completed = true;
            }
          }
        } else {
          state.prevRegsDone[i] = 0;
        }
      }

      if (state.prevRowCounts) state.prevRowCounts[i] = analysis.rowCount[i];
      if (state.prevColCounts) state.prevColCounts[i] = analysis.colCount[i];
    }

    if (newBad.length && !suppress) {
      for (const idx of newBad) shakeCell(idx);
      haptic([20, 30, 20]);
      playSound("conflict");
    }
    state.prevBad = analysis.bad.slice();

    if (completed && !analysis.win) {
      haptic([8, 20, 8]);
      playSound("line");
    }

    els.chipRows.textContent = `Rows ${analysis.rowsDone}/${size}`;
    els.chipCols.textContent = `Cols ${analysis.colsDone}/${size}`;
    els.chipRegions.textContent = `Regions ${analysis.regsDone}/${size}`;
    els.chipRows.className = "chip" + (analysis.rowOver ? " over" : analysis.rowsDone === size ? " done" : "");
    els.chipCols.className = "chip" + (analysis.colOver ? " over" : analysis.colsDone === size ? " done" : "");
    els.chipRegions.className = "chip" + (analysis.regOver ? " over" : analysis.regsDone === size ? " done" : "");

    if (analysis.win) {
      els.status.textContent = `Solved — every row, column and region has ${stars} star${stars === 1 ? "" : "s"}.`;
      els.status.className = "good";
    } else if (analysis.rowOver || analysis.colOver || analysis.regOver) {
      els.status.textContent = "Too many stars in a row, column, or region.";
      els.status.className = "bad";
    } else if (analysis.adjacency) {
      els.status.textContent = "Two stars are touching — separate them.";
      els.status.className = "bad";
    } else if (state.tool === "paint") {
      els.status.textContent = "Paint mode — tap or drag to color cells. Paint never changes the solution.";
      els.status.className = "";
    } else {
      els.status.textContent = `Place ${stars} star${stars === 1 ? "" : "s"} in every row, column, and region.`;
      els.status.className = "";
    }

    if (analysis.win) {
      if (suppress) {
        state.run.celebrated = true;
      } else if (!state.run.celebrated) {
        state.run.celebrated = true;
        celebrateWin(state.run.hints === 0 && !state.run.autoLinesUsed);
      }
    }

    els.winBanner.hidden = !analysis.win;
    els.board.classList.toggle("solved", analysis.win);
    updateControls();
  }

  function updateBoardMode() {
    els.board.classList.toggle("paint-mode", state.tool === "paint");
  }

  function syncPalette() {
    for (const btn of els.paintPalette.querySelectorAll("button")) {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.paint) === state.paintColor));
    }
  }

  function setTool(tool) {
    if (tool !== "paint" && state.stroke) finishStroke();
    state.tool = tool;
    els.paintBar.hidden = tool !== "paint";
    els.paintTool.setAttribute("aria-pressed", String(tool === "paint"));
    updateBoardMode();
    syncPalette();
    updateControls();
  }

  function buildPalette() {
    const frag = document.createDocumentFragment();
    for (const paint of PAINTS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch";
      btn.dataset.paint = String(paint.value);
      btn.style.setProperty("--swatch", paint.color);
      btn.setAttribute("aria-label", `${paint.name} paint`);
      btn.title = `${paint.name} paint`;
      btn.addEventListener("click", () => {
        state.paintColor = paint.value;
        syncPalette();
        if (state.tool !== "paint") setTool("paint");
        if (state.puzzle) render();
      });
      frag.appendChild(btn);
    }
    const eraser = document.createElement("button");
    eraser.type = "button";
    eraser.className = "swatch eraser";
    eraser.dataset.paint = "0";
    eraser.setAttribute("aria-label", "Erase paint");
    eraser.title = "Erase paint";
    eraser.textContent = "⌫";
    eraser.addEventListener("click", () => {
      state.paintColor = 0;
      syncPalette();
      if (state.tool !== "paint") setTool("paint");
      if (state.puzzle) render();
    });
    frag.appendChild(eraser);
    els.paintPalette.appendChild(frag);
    syncPalette();
  }

  function onBoardPointerDown(event) {
    if (event.isPrimary === false) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const cell = event.target.closest ? event.target.closest(".cell") : null;
    if (!cell || !els.board.contains(cell)) return;
    event.preventDefault();
    state.lastPointerAt = performance.now();
    if (state.stroke) finishStroke();
    if (state.loading || !state.puzzle) return;
    const idx = Number(cell.dataset.index);
    cell.focus({ preventScroll: true });
    tapRipple(cell, event.clientX, event.clientY);
    if (state.tool === "paint") {
      const value = paintValueFor(idx);
      if (state.paint[idx] === value) return;
      state.stroke = {
        kind: "paint",
        pointerId: event.pointerId,
        value,
        snapshot: snapshot(),
        changed: false,
        lastX: event.clientX,
        lastY: event.clientY,
      };
      try {
        els.board.setPointerCapture(event.pointerId);
      } catch (err) {
        /* Ignore. */
      }
      paintAt(idx, value);
      haptic(4);
      playSound("paint");
    } else {
      state.stroke = {
        kind: "mark",
        pointerId: event.pointerId,
        startIdx: idx,
        snapshot: snapshot(),
        changed: false,
        lastX: event.clientX,
        lastY: event.clientY,
      };
      try {
        els.board.setPointerCapture(event.pointerId);
      } catch (err) {
        /* Ignore. */
      }
      const next = nextMark(state.marks[idx]);
      setMark(idx, next);
      state.stroke.changed = true;
      haptic(next === C.STAR ? [8, 25, 12] : next === C.MARK ? 5 : 3);
      playSound(next === C.STAR ? "star" : next === C.MARK ? "x" : "erase");
      render();
      animateGlyph(idx, next === C.STAR ? "star" : next === C.MARK ? "x" : "clear");
    }
  }

  function onBoardPointerMove(event) {
    const stroke = state.stroke;
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    event.preventDefault();
    const dx = event.clientX - stroke.lastX;
    const dy = event.clientY - stroke.lastY;
    const distance = Math.hypot(dx, dy);
    const boardSize = els.board.getBoundingClientRect().width / state.puzzle.size;
    const samples = Math.max(1, Math.ceil(distance / Math.max(4, boardSize * 0.45)));
    for (let i = 1; i <= samples; i++) {
      processStrokePoint(stroke.lastX + (dx * i) / samples, stroke.lastY + (dy * i) / samples, stroke);
    }
    stroke.lastX = event.clientX;
    stroke.lastY = event.clientY;
  }

  function onBoardPointerEnd(event) {
    if (!state.stroke) return;
    if (event && event.pointerId !== state.stroke.pointerId) return;
    const stroke = state.stroke;
    state.stroke = null;
    if (event) {
      try {
        els.board.releasePointerCapture(event.pointerId);
      } catch (err) {
        /* Ignore. */
      }
    }
    if (stroke.changed) {
      commitSnapshot(stroke.snapshot);
      render();
      save();
    }
  }

  function onBoardKeyboardClick(event) {
    if (event.detail !== 0) return;
    if (performance.now() - state.lastPointerAt < 700) return;
    const cell = event.target.closest ? event.target.closest(".cell") : null;
    if (!cell) return;
    const idx = Number(cell.dataset.index);
    tapRipple(cell);
    if (state.tool === "paint") paintOne(idx);
    else cycleCell(idx);
  }

  function save() {
    if (!state.puzzle) return;
    const { size, stars, regions, solution, unique, seed, deduction } = state.puzzle;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          v: 2,
          diff: state.diff.id,
          size,
          stars,
          regions: Array.from(regions),
          solution: Array.from(solution),
          unique,
          seed,
          deduction: deduction || null,
          marks: Array.from(state.marks),
          auto: Array.from(state.auto),
          paint: Array.from(state.paint),
        })
      );
    } catch (err) {
      /* Storage can be unavailable in private mode. */
    }
  }

  function loadSaved() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) raw = localStorage.getItem("star-battle.v1");
    } catch (err) {
      return null;
    }
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      if (data.v !== 1 && data.v !== 2) return null;
      let diff = CONFIGS[data.diff];
      if (!diff && LEGACY_DIFFS[data.diff]) diff = CONFIGS[LEGACY_DIFFS[data.diff]];
      if (!diff) diff = Object.values(CONFIGS).find((config) => config.size === data.size && config.stars === data.stars);
      if (!diff) return null;
      if (data.size !== diff.size || data.stars !== diff.stars) return null;
      const total = diff.size * diff.size;
      if (!Array.isArray(data.regions) || data.regions.length !== total) return null;
      if (!Array.isArray(data.solution) || data.solution.length !== diff.size * diff.stars) return null;
      if (!Array.isArray(data.marks) || data.marks.length !== total) return null;
      const regions = Int16Array.from(data.regions);
      if (new Set(regions).size !== diff.size) return null;
      for (const reg of regions) if (!Number.isInteger(reg) || reg < 0 || reg >= diff.size) return null;
      if (!C.validateSolution(diff.size, diff.stars, regions, data.solution)) return null;
      const marks = Uint8Array.from(data.marks);
      for (const mark of marks) if (mark > 2) return null;
      const auto = new Uint8Array(total);
      if (data.v === 2 && Array.isArray(data.auto) && data.auto.length === total) {
        for (let i = 0; i < total; i++) auto[i] = data.auto[i] ? 1 : 0;
      }
      const paint = new Uint8Array(total);
      if (data.v === 2 && Array.isArray(data.paint) && data.paint.length === total) {
        for (let i = 0; i < total; i++) {
          const value = Number(data.paint[i]) || 0;
          paint[i] = value >= 0 && value <= PAINTS.length ? value : 0;
        }
      }
      return {
        diff,
        puzzle: {
          size: diff.size,
          stars: diff.stars,
          regions,
          solution: Int16Array.from(data.solution),
          unique: data.unique !== false,
          seed: data.seed || 0,
          deduction:
            data.deduction && typeof data.deduction === "object"
              ? {
                  level: Number(data.deduction.level) || 0,
                  cycles: Number(data.deduction.cycles) || 0,
                  rules: data.deduction.rules || {},
                  maxLevel: Number(data.deduction.maxLevel) || 0,
                  pack: typeof data.deduction.pack === "string" ? data.deduction.pack : "",
                }
              : null,
        },
        marks,
        auto,
        paint,
      };
    } catch (err) {
      return null;
    }
  }

  function onSettingChange(key, value) {
    state.settings[key] = value;

    if (key === "autoLines" && value && state.puzzle) state.run.autoLinesUsed = true;

    let changed = false;
    if ((key === "autoNeighbors" || key === "autoLines") && state.puzzle && !state.loading) {
      const snap = snapshot();
      changed = applyAutoMarks();
      if (changed) commitSnapshot(snap);
    }
    if (key === "animations" || key === "regionColors" || key === "regionLabels") {
      applyDisplaySettings();
    }
    if (key === "sound" && value) {
      ensureAudio();
      playSound("star");
    }

    saveSettings();
    if (changed) save();
    if (state.puzzle && !state.loading) render();
  }

  function openSettings() {
    syncSettingsUI();
    if (typeof els.settingsDialog.showModal === "function") els.settingsDialog.showModal();
    else els.settingsDialog.setAttribute("open", "");
  }

  function closeSettings() {
    if (typeof els.settingsDialog.close === "function") els.settingsDialog.close();
    else els.settingsDialog.removeAttribute("open");
  }

  function bindEvents() {
    els.modeSelect.addEventListener("change", () => {
      const mode = Number(els.modeSelect.value);
      const difficulty = state.diff ? state.diff.difficulty : "easy";
      const diff = configFor(mode, difficulty) || configsForMode(mode)[0];
      if (diff) startNewPuzzle(diff);
    });
    els.difficultySelect.addEventListener("change", () => {
      if (!state.diff) return;
      const diff = configFor(state.diff.mode, els.difficultySelect.value);
      if (diff) startNewPuzzle(diff);
    });
    els.newPuzzle.addEventListener("click", () => startNewPuzzle(state.diff));
    els.undo.addEventListener("click", undo);
    els.redo.addEventListener("click", redo);
    els.clear.addEventListener("click", clearBoard);
    els.hint.addEventListener("click", hint);
    els.paintTool.addEventListener("click", () => {
      if (state.tool === "paint") setTool("play");
      else setTool("paint");
      if (state.puzzle) render();
    });
    els.paintDone.addEventListener("click", () => {
      setTool("play");
      if (state.puzzle) render();
    });
    els.settingsBtn.addEventListener("click", openSettings);
    els.settingsClose.addEventListener("click", closeSettings);
    els.settingsDialog.addEventListener("click", (event) => {
      if (event.target === els.settingsDialog) closeSettings();
    });
    els.optAutoNeighbors.addEventListener("change", () => onSettingChange("autoNeighbors", els.optAutoNeighbors.checked));
    els.optAutoLines.addEventListener("change", () => onSettingChange("autoLines", els.optAutoLines.checked));
    els.optHaptics.addEventListener("change", () => onSettingChange("haptics", els.optHaptics.checked));
    els.optAnimations.addEventListener("change", () => onSettingChange("animations", els.optAnimations.checked));
    els.optRegionColors.addEventListener("change", () => onSettingChange("regionColors", els.optRegionColors.checked));
    els.optRegionLabels.addEventListener("change", () => onSettingChange("regionLabels", els.optRegionLabels.checked));
    els.optSound.addEventListener("change", () => onSettingChange("sound", els.optSound.checked));

    els.board.addEventListener("pointerdown", onBoardPointerDown);
    els.board.addEventListener("pointermove", onBoardPointerMove);
    els.board.addEventListener("pointerup", onBoardPointerEnd);
    els.board.addEventListener("pointercancel", onBoardPointerEnd);
    els.board.addEventListener("click", onBoardKeyboardClick);
    els.board.addEventListener("contextmenu", (event) => event.preventDefault());

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        save();
        saveQueues();
      } else {
        if (swRegistration) swRegistration.update().catch(() => {});
        runBackground();
      }
    });
    window.addEventListener("pagehide", () => {
      save();
      saveQueues();
    });
  }

  function init() {
    state.settings = loadSettings();
    buildPalette();
    syncSettingsUI();
    applyDisplaySettings();
    if (motionQuery.addEventListener) {
      motionQuery.addEventListener("change", () => {
        reduceMotion = motionQuery.matches;
        applyDisplaySettings();
      });
    }
    bindEvents();
    setTool("play");
    loadQueues();
    const saved = loadSaved();
    if (saved) applyPuzzle(saved.puzzle, saved.diff, saved);
    else startNewPuzzle(DEFAULT_CONFIG);
    if (els.buildInfo) els.buildInfo.textContent = `Build ${BUILD}`;
    runBackground();
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      const hadController = !!navigator.serviceWorker.controller;
      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadController || refreshing) return;
        refreshing = true;
        location.reload();
      });
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then((registration) => {
          swRegistration = registration;
          registration.update().catch(() => {});
        })
        .catch(() => {});
    }
  }

  init();
})();
