/* Star Battle / Two Not Touch puzzle generator and solver.
 * Dependency-free; works in browsers, Web Workers and Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarBattleCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const EMPTY = 0;
  const STAR = 1;
  const MARK = 2;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randomSeed() {
    const c = typeof crypto !== "undefined" ? crypto : null;
    if (c && typeof c.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      c.getRandomValues(buf);
      return buf[0];
    }
    return (Math.random() * 0x100000000) >>> 0;
  }

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  // All legal K-star placements inside one row: column indices are sorted and
  // never adjacent. For 10x10 / 2 stars that is only 36 possibilities.
  function rowCombinations(size, stars) {
    const combos = [];
    const cur = [];
    function gen(start, depth) {
      if (depth === stars) {
        combos.push(cur.slice());
        return;
      }
      for (let c = start; c < size; c++) {
        if (depth > 0 && c <= cur[depth - 1] + 1) continue;
        cur.push(c);
        gen(c + 2, depth + 1);
        cur.pop();
      }
    }
    gen(0, 0);
    return combos;
  }

  function neighbors4(cell, size, fn) {
    const r = Math.floor(cell / size);
    const c = cell % size;
    if (r > 0) fn(cell - size);
    if (r < size - 1) fn(cell + size);
    if (c > 0) fn(cell - 1);
    if (c < size - 1) fn(cell + 1);
  }

  // Grow one connected region per star-quota from randomly placed seeds, then
  // flood the rest. Regions vary in size, which is what usually makes a board
  // tight enough to have a unique solution.
  function generateRegions(size, stars, rng) {
    const total = size * size;
    const regions = new Int16Array(total).fill(-1);
    const sizes = new Int16Array(size);
    const frontiers = new Array(size);
    let placed = 0;

    while (placed < size) {
      const cell = Math.floor(rng() * total);
      if (regions[cell] !== -1) continue;
      regions[cell] = placed;
      sizes[placed] = 1;
      frontiers[placed] = new Set();
      placed++;
    }

    for (let cell = 0; cell < total; cell++) {
      const reg = regions[cell];
      if (reg < 0) continue;
      neighbors4(cell, size, (nb) => {
        if (regions[nb] === -1) frontiers[reg].add(nb);
      });
    }

    const minSize = stars * 2 - 1;
    while (true) {
      const needy = [];
      for (let reg = 0; reg < size; reg++) {
        if (sizes[reg] >= minSize) continue;
        const frontier = frontiers[reg];
        for (const key of frontier) {
          if (regions[key] !== -1) frontier.delete(key);
        }
        if (frontier.size) needy.push(reg);
      }
      if (!needy.length) break;

      const reg = needy[Math.floor(rng() * needy.length)];
      const keys = Array.from(frontiers[reg]);
      const cell = keys[Math.floor(rng() * keys.length)];
      frontiers[reg].delete(cell);
      if (regions[cell] !== -1) continue;
      regions[cell] = reg;
      sizes[reg]++;
      neighbors4(cell, size, (nb) => {
        if (regions[nb] === -1) frontiers[reg].add(nb);
      });
    }

    const frontier = [];
    const inFrontier = new Uint8Array(total);
    for (let cell = 0; cell < total; cell++) {
      if (regions[cell] !== -1) continue;
      let touches = false;
      neighbors4(cell, size, (nb) => {
        if (regions[nb] !== -1) touches = true;
      });
      if (touches) {
        frontier.push(cell);
        inFrontier[cell] = 1;
      }
    }

    while (frontier.length) {
      const pick = Math.floor(rng() * frontier.length);
      const cell = frontier[pick];
      frontier[pick] = frontier[frontier.length - 1];
      frontier.pop();
      inFrontier[cell] = 0;

      const options = [];
      neighbors4(cell, size, (nb) => {
        if (regions[nb] !== -1) options.push(regions[nb]);
      });
      if (!options.length) continue;
      const reg = options[Math.floor(rng() * options.length)];
      regions[cell] = reg;
      sizes[reg]++;
      neighbors4(cell, size, (nb) => {
        if (regions[nb] === -1 && !inFrontier[nb]) {
          frontier.push(nb);
          inFrontier[nb] = 1;
        }
      });
    }

    for (let cell = 0; cell < total; cell++) {
      if (regions[cell] === -1) return null;
    }
    for (let reg = 0; reg < size; reg++) {
      if (sizes[reg] < minSize) return null;
    }
    return regions;
  }

  // Exact count of valid layouts, capped at `limit`. Row combinations plus
  // column/region pigeonhole bounds keep 10x10 boards in the low milliseconds.
  function countSolutions(size, stars, regions, limit, options) {
    const cap = limit || 2;
    const opts = options || {};
    const maxNodes = opts.maxNodes || Infinity;
    const deadline = opts.deadline || 0;
    let aborted = false;
    const combos = rowCombinations(size, stars);
    const colCount = new Uint8Array(size);
    const regCount = new Uint8Array(size);
    const cellsByRowRegion = new Int16Array(size * size);
    for (let cell = 0; cell < size * size; cell++) {
      cellsByRowRegion[Math.floor(cell / size) * size + regions[cell]]++;
    }
    // remCells[r * size + g] = number of region-g cells in rows r..size-1.
    const remCells = new Int16Array(size * size);
    const cumulative = new Int16Array(size);
    for (let r = size - 1; r >= 0; r--) {
      for (let g = 0; g < size; g++) cumulative[g] += cellsByRowRegion[r * size + g];
      for (let g = 0; g < size; g++) remCells[r * size + g] = cumulative[g];
    }

    const placed = new Array(size);
    const solutions = [];
    let nodes = 0;

    function rec(row, prev) {
      nodes++;
      if (nodes > maxNodes || (deadline && (nodes & 255) === 0 && Date.now() > deadline)) {
        aborted = true;
        return true;
      }
      if (row === size) {
        for (let c = 0; c < size; c++) if (colCount[c] !== stars) return false;
        for (let g = 0; g < size; g++) if (regCount[g] !== stars) return false;
        const solution = [];
        for (let r = 0; r < size; r++) {
          for (const c of placed[r]) solution.push(r * size + c);
        }
        solutions.push(solution);
        return solutions.length >= cap;
      }

      const remainingRows = size - row;
      for (let c = 0; c < size; c++) {
        if (colCount[c] + remainingRows < stars) return false;
      }
      for (let g = 0; g < size; g++) {
        if (regCount[g] + remCells[row * size + g] < stars) return false;
      }

      for (let i = 0; i < combos.length; i++) {
        const combo = combos[i];
        let ok = true;
        for (let j = 0; j < combo.length && ok; j++) {
          const c = combo[j];
          if (colCount[c] >= stars) {
            ok = false;
            break;
          }
          for (let k = 0; k < prev.length; k++) {
            if (Math.abs(c - prev[k]) <= 1) {
              ok = false;
              break;
            }
          }
          if (!ok) break;
          const g = regions[row * size + c];
          if (regCount[g] >= stars) ok = false;
        }
        if (!ok) continue;

        for (const c of combo) {
          colCount[c]++;
          regCount[regions[row * size + c]]++;
        }
        let over = false;
        for (const c of combo) {
          if (regCount[regions[row * size + c]] > stars) {
            over = true;
            break;
          }
        }
        let done = false;
        if (!over) {
          placed[row] = combo;
          done = rec(row + 1, combo);
        }
        for (const c of combo) {
          colCount[c]--;
          regCount[regions[row * size + c]]--;
        }
        if (done) return true;
      }
      return false;
    }

    rec(0, []);
    return { count: solutions.length, nodes, solutions, aborted };
  }

  function validateSolution(size, stars, regions, solution) {
    if (solution.length !== size * stars) return false;
    const rowCount = new Uint8Array(size);
    const colCount = new Uint8Array(size);
    const regCount = new Uint8Array(size);
    const seen = new Uint8Array(size * size);
    for (const cell of solution) {
      if (cell < 0 || cell >= size * size || seen[cell]) return false;
      seen[cell] = 1;
      rowCount[Math.floor(cell / size)]++;
      colCount[cell % size]++;
      regCount[regions[cell]]++;
    }
    for (let i = 0; i < size; i++) {
      if (rowCount[i] !== stars || colCount[i] !== stars || regCount[i] !== stars) return false;
    }
    for (const cell of solution) {
      const r = Math.floor(cell / size);
      const c = cell % size;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
          if (seen[nr * size + nc]) return false;
        }
      }
    }
    return true;
  }

  // Retry region layouts until a unique solution is found or the attempt/time
  // budget runs out. If the budget expires, return the first valid (but
  // possibly non-unique) puzzle so the player is never left waiting forever.
  function generatePuzzle(options) {
    const opts = options || {};
    const size = opts.size || 8;
    const stars = opts.stars || 1;
    const seed = opts.seed == null ? randomSeed() : opts.seed >>> 0;
    const maxAttempts = opts.maxAttempts || 4000;
    const timeBudgetMs = opts.timeBudgetMs || 2500;
    const rng = mulberry32(seed);
    const started = Date.now();
    const accept = typeof opts.accept === "function" ? opts.accept : null;
    const allowFallback = opts.allowFallback !== false;
    let fallback = null;
    let attempts = 0;
    let nodes = 0;

    for (; attempts < maxAttempts; attempts++) {
      if (attempts > 0 && Date.now() - started >= timeBudgetMs) break;
      if (opts.onProgress && attempts > 0 && attempts % 64 === 0) {
        opts.onProgress({ attempts, nodes });
      }
      const regions = generateRegions(size, stars, rng);
      if (!regions) continue;
      const candidateDeadline = Date.now() + (opts.candidateTimeBudgetMs || 5000);
      const result = countSolutions(size, stars, regions, 2, {
        maxNodes: opts.maxNodes || 2000000,
        deadline: Math.min(started + timeBudgetMs, candidateDeadline),
      });
      nodes += result.nodes;
      if (result.aborted || !result.count) continue;
      const solution = result.solutions[0];
      if (!validateSolution(size, stars, regions, solution)) continue;
      const regionSizes = new Array(size).fill(0);
      for (let i = 0; i < size * size; i++) regionSizes[regions[i]]++;
      const puzzle = {
        size,
        stars,
        seed,
        regions: Array.from(regions),
        solution,
        unique: result.count === 1,
        stats: {
          attempts: attempts + 1,
          solverNodes: result.nodes,
          regionSizes,
        },
      };
      if (puzzle.unique) {
        if (!accept || accept(puzzle)) return puzzle;
        continue;
      }
      if (allowFallback && !fallback) fallback = puzzle;
      if (opts.onProgress) opts.onProgress({ attempts: attempts + 1, nodes });
    }

    if (allowFallback && fallback) {
      fallback.stats.totalNodes = nodes;
      return fallback;
    }
    return null;
  }

  return {
    EMPTY,
    STAR,
    MARK,
    mulberry32,
    randomSeed,
    rowCombinations,
    generateRegions,
    countSolutions,
    validateSolution,
    generatePuzzle,
  };
});
