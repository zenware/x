/* Star Battle UI. Depends on core.js (StarBattleCore). */
(function () {
  "use strict";

  const C = window.StarBattleCore;
  const STORAGE_KEY = "star-battle.v1";
  const DIFFS = {
    easy: { id: "easy", size: 6, stars: 1, label: "Easy" },
    classic: { id: "classic", size: 8, stars: 1, label: "Classic" },
    tough: { id: "tough", size: 10, stars: 2, label: "Tough" },
  };
  const DEFAULT_DIFF = "tough";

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
    difficulty: $("difficulty"),
    brush: $("brush"),
    newPuzzle: $("newPuzzle"),
    undo: $("undo"),
    hint: $("hint"),
    clear: $("clear"),
  };

  const state = {
    diff: DIFFS[DEFAULT_DIFF],
    puzzle: null,
    marks: null,
    history: [],
    brush: C.STAR,
    loading: false,
    focusIndex: 0,
  };

  let requestId = 0;
  let activeRequest = null;
  let worker = null;
  let workerBroken = false;

  function randomSeed() {
    return C.randomSeed();
  }

  function setSelectedDiff(diff) {
    state.diff = diff;
    for (const btn of els.difficulty.querySelectorAll("button")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.diff === diff.id));
    }
  }

  function setBrush(brush) {
    state.brush = brush;
    for (const btn of els.brush.querySelectorAll("button")) {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.brush === "star" ? C.STAR : C.MARK) === brush));
    }
    updateControls();
  }

  function setVerified(puzzle) {
    if (!puzzle) {
      els.verified.textContent = "Generating…";
      els.verified.className = "badge";
      els.verified.title = "";
    } else if (puzzle.unique) {
      els.verified.textContent = "Unique solution ✓";
      els.verified.className = "badge ok";
      els.verified.title = "Verified: this puzzle has exactly one valid solution.";
    } else {
      els.verified.textContent = "Multiple solutions";
      els.verified.className = "badge warn";
      els.verified.title = "This generated board has more than one valid solution. Hints are disabled.";
    }
  }

  function setLoading(on, diff) {
    state.loading = on;
    els.loading.hidden = !on;
    if (on) {
      const d = diff || state.diff;
      els.loadingText.textContent = `Building a ${d.label.toLowerCase()} board…`;
      els.status.textContent = `Generating a ${d.label.toLowerCase()} puzzle…`;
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
    els.newPuzzle.disabled = state.loading;
    for (const btn of els.difficulty.querySelectorAll("button")) btn.disabled = state.loading;
    for (const btn of els.brush.querySelectorAll("button")) btn.disabled = disabled;
    els.undo.disabled = disabled || state.history.length === 0;
    els.clear.disabled = disabled || !state.marks || !state.marks.some((m) => m !== C.EMPTY);
    els.hint.disabled = disabled || !state.puzzle.unique || !els.winBanner.hidden;
    els.hint.title = hasPuzzle && !state.puzzle.unique ? "Hints need a puzzle with a unique solution" : "";
  }

  function getWorker() {
    if (worker) return worker;
    if (workerBroken) return null;
    try {
      worker = new Worker("./worker.js");
      worker.onmessage = onWorkerMessage;
      worker.onerror = onWorkerError;
      worker.onmessageerror = onWorkerError;
      return worker;
    } catch (err) {
      workerBroken = true;
      worker = null;
      return null;
    }
  }

  function onWorkerMessage(event) {
    const data = event.data || {};
    if (!activeRequest || data.id !== activeRequest.id || data.id !== requestId) return;
    if (data.progress) {
      if (data.progress.attempts) {
        els.loadingText.textContent = `Searching for a unique board… (${data.progress.attempts} layouts tried)`;
      }
      return;
    }
    const request = activeRequest;
    clearTimeout(request.timeout);
    activeRequest = null;
    if (data.puzzle) {
      applyPuzzle(data.puzzle, request.diff, null);
    } else {
      generateOnMain(request.id, request.diff, request.options, data.error);
    }
  }

  function onWorkerError(event) {
    console.error("Star Battle worker failed", event);
    workerBroken = true;
    if (worker) worker.terminate();
    worker = null;
    if (!activeRequest) return;
    const request = activeRequest;
    clearTimeout(request.timeout);
    activeRequest = null;
    if (request.id === requestId) generateOnMain(request.id, request.diff, request.options, "Worker failed");
  }

  function generateOnMain(id, diff, options, error) {
    if (id !== requestId) return;
    let puzzle = null;
    try {
      puzzle = C.generatePuzzle(options);
    } catch (err) {
      console.error(err);
    }
    if (id !== requestId) return;
    if (!puzzle) {
      setLoading(false);
      els.status.textContent = "Could not generate a puzzle. Try again.";
      els.status.className = "bad";
      els.verified.textContent = "Generation failed";
      els.verified.className = "badge warn";
      updateControls();
      return;
    }
    applyPuzzle(puzzle, diff, null);
  }

  function startNewPuzzle(diff) {
    if (state.loading) return;
    setSelectedDiff(diff);
    setLoading(true, diff);
    const id = ++requestId;
    const options = {
      size: diff.size,
      stars: diff.stars,
      seed: randomSeed(),
      maxAttempts: 6000,
      timeBudgetMs: diff.stars > 1 ? 4000 : 2500,
    };
    const w = getWorker();
    if (!w) {
      setTimeout(() => generateOnMain(id, diff, options, "No worker"), 30);
      return;
    }
    const timeout = setTimeout(() => {
      if (!activeRequest || activeRequest.id !== id) return;
      activeRequest = null;
      if (worker) worker.terminate();
      worker = null;
      generateOnMain(id, diff, options, "Worker timed out");
    }, 18000);
    activeRequest = { id, diff, options, timeout };
    w.postMessage({ id, options });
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
      stats: puzzle.stats || null,
    };
  }

  function applyPuzzle(rawPuzzle, diff, savedMarks) {
    const puzzle = normalizePuzzle(rawPuzzle);
    if (!puzzle) {
      setLoading(false);
      els.status.textContent = "Generated puzzle was invalid. Try again.";
      els.status.className = "bad";
      return;
    }
    setSelectedDiff(diff || DIFFS[DEFAULT_DIFF]);
    state.puzzle = puzzle;
    const total = puzzle.size * puzzle.size;
    state.marks = savedMarks ? Uint8Array.from(savedMarks) : new Uint8Array(total);
    if (state.marks.length !== total) state.marks = new Uint8Array(total);
    state.history = [];
    state.focusIndex = 0;
    setLoading(false);
    setVerified(puzzle);
    buildBoard();
    render();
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
    const total = size * size;
    els.board.innerHTML = "";
    els.board.style.setProperty("--n", String(size));
    els.rowCounts.innerHTML = "";
    els.rowCounts.style.setProperty("--n", String(size));
    els.colCounts.innerHTML = "";
    els.colCounts.style.setProperty("--n", String(size));
    els.board.setAttribute("aria-label", `Star Battle ${size} by ${size}, ${stars} star${stars === 1 ? "" : "s"} per row, column and region`);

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

        btn.addEventListener("click", () => onCell(idx, false));
        btn.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          onCell(idx, true);
        });
        btn.addEventListener("focus", () => setFocusIndex(idx));
        btn.addEventListener("keydown", (event) => onCellKeydown(event, idx));
        frag.appendChild(btn);
      }
    }
    els.board.appendChild(frag);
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

  function pushHistory(changes) {
    if (!changes.length) return;
    state.history.push(changes);
    if (state.history.length > 400) state.history.shift();
  }

  function onCell(idx, markMode) {
    if (state.loading || !state.puzzle) return;
    const brush = markMode ? C.MARK : state.brush;
    const current = state.marks[idx];
    let next;
    if (brush === C.STAR) next = current === C.STAR ? C.EMPTY : C.STAR;
    else next = current === C.MARK ? C.EMPTY : C.MARK;
    if (next === current) return;
    pushHistory([{ idx, prev: current }]);
    state.marks[idx] = next;
    render();
    save();
  }

  function undo() {
    const batch = state.history.pop();
    if (!batch) return;
    for (const change of batch) state.marks[change.idx] = change.prev;
    render();
    save();
  }

  function clearBoard() {
    if (!state.marks) return;
    const changes = [];
    for (let i = 0; i < state.marks.length; i++) {
      if (state.marks[i] !== C.EMPTY) {
        changes.push({ idx: i, prev: state.marks[i] });
        state.marks[i] = C.EMPTY;
      }
    }
    if (!changes.length) return;
    pushHistory(changes);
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
      pushHistory([{ idx: wrong, prev: state.marks[wrong] }]);
      state.marks[wrong] = C.MARK;
      render();
      save();
      if (els.winBanner.hidden) {
        els.status.textContent = "Hint: that star cannot be in a valid solution.";
        els.status.className = "bad";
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
    pushHistory([{ idx: pick, prev: state.marks[pick] }]);
    state.marks[pick] = C.STAR;
    render();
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

    const win = !rowOver && !colOver && !regOver && !adjacency && rowsDone === size && colsDone === size && regsDone === size;
    return { rowCount, colCount, regCount, bad, rowOver, colOver, regOver, adjacency, rowsDone, colsDone, regsDone, win };
  }

  function cellLabel(idx) {
    const { size, regions } = state.puzzle;
    const r = Math.floor(idx / size);
    const c = idx % size;
    const mark = state.marks[idx];
    const status = mark === C.STAR ? "star" : mark === C.MARK ? "ruled out" : "empty";
    return `Row ${r + 1}, column ${c + 1}, region ${regionLabel(regions[idx])}, ${status}`;
  }

  function render() {
    if (!state.puzzle) return;
    const analysis = analyze();
    const { size, stars } = state.puzzle;
    const cells = els.board.children;
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      const mark = state.marks[idx];
      const glyph = cell.querySelector(".glyph");
      if (glyph) glyph.textContent = mark === C.STAR ? "★" : mark === C.MARK ? "×" : "";
      cell.dataset.mark = mark === C.STAR ? "star" : mark === C.MARK ? "x" : "";
      cell.classList.toggle("conflict", analysis.bad[idx] === 1);
      cell.setAttribute("aria-label", cellLabel(idx));
    }

    for (let i = 0; i < size; i++) {
      const rowEl = els.rowCounts.children[i];
      rowEl.textContent = String(analysis.rowCount[i]);
      rowEl.className = "count" + (analysis.rowCount[i] === stars ? " done" : analysis.rowCount[i] > stars ? " over" : "");
      const colEl = els.colCounts.children[i];
      colEl.textContent = String(analysis.colCount[i]);
      colEl.className = "count" + (analysis.colCount[i] === stars ? " done" : analysis.colCount[i] > stars ? " over" : "");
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
    } else {
      els.status.textContent = `Place ${stars} star${stars === 1 ? "" : "s"} in every row, column, and region.`;
      els.status.className = "";
    }
    els.winBanner.hidden = !analysis.win;
    els.board.classList.toggle("solved", analysis.win);
    updateControls();
  }

  function save() {
    if (!state.puzzle) return;
    const { size, stars, regions, solution, unique, seed } = state.puzzle;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          v: 1,
          diff: state.diff.id,
          size,
          stars,
          regions: Array.from(regions),
          solution: Array.from(solution),
          unique,
          seed,
          marks: Array.from(state.marks),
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
    } catch (err) {
      return null;
    }
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      if (data.v !== 1) return null;
      const diff = DIFFS[data.diff];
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
      return {
        diff,
        marks,
        puzzle: {
          size: diff.size,
          stars: diff.stars,
          regions,
          solution: Int16Array.from(data.solution),
          unique: data.unique !== false,
          seed: data.seed || 0,
        },
      };
    } catch (err) {
      return null;
    }
  }

  function bindEvents() {
    els.difficulty.addEventListener("click", (event) => {
      const btn = event.target.closest("button[data-diff]");
      if (!btn || state.loading) return;
      const diff = DIFFS[btn.dataset.diff];
      if (!diff) return;
      startNewPuzzle(diff);
    });
    els.brush.addEventListener("click", (event) => {
      const btn = event.target.closest("button[data-brush]");
      if (!btn) return;
      setBrush(btn.dataset.brush === "star" ? C.STAR : C.MARK);
    });
    els.newPuzzle.addEventListener("click", () => startNewPuzzle(state.diff));
    els.undo.addEventListener("click", undo);
    els.clear.addEventListener("click", clearBoard);
    els.hint.addEventListener("click", hint);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") save();
    });
    window.addEventListener("pagehide", save);
  }

  function init() {
    bindEvents();
    setBrush(C.STAR);
    const saved = loadSaved();
    if (saved) {
      applyPuzzle(saved.puzzle, saved.diff, saved.marks);
    } else {
      startNewPuzzle(DIFFS[DEFAULT_DIFF]);
    }
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  init();
})();
