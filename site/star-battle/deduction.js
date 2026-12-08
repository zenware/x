/* Sound, non-branching deduction engine for Star Battle.
 *
 * Rules only apply consequences of the current board state. There is no
 * trial-and-error placement and no contradiction lookahead. A puzzle is
 * accepted only if this engine reaches the solution using the selected pack.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarBattleDeduction = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const UNKNOWN = 0;
  const STAR = 1;
  const X = 2;

  function createBoard(size, stars, regions) {
    const total = size * size;
    const rowCells = Array.from({ length: size }, () => []);
    const colCells = Array.from({ length: size }, () => []);
    const regionCells = Array.from({ length: size }, () => []);
    for (let idx = 0; idx < total; idx++) {
      const r = Math.floor(idx / size);
      const c = idx % size;
      const g = regions[idx];
      rowCells[r].push(idx);
      colCells[c].push(idx);
      regionCells[g].push(idx);
    }
    return { size, stars, regions, total, rowCells, colCells, regionCells };
  }

  function initState(board) {
    const state = {
      marks: new Uint8Array(board.total),
      rowStars: new Uint8Array(board.size),
      colStars: new Uint8Array(board.size),
      regStars: new Uint8Array(board.size),
      rowUnknown: new Uint8Array(board.size),
      colUnknown: new Uint8Array(board.size),
      regUnknown: new Uint8Array(board.size),
    };
    for (let idx = 0; idx < board.total; idx++) {
      state.rowUnknown[Math.floor(idx / board.size)]++;
      state.colUnknown[idx % board.size]++;
      state.regUnknown[board.regions[idx]]++;
    }
    return state;
  }

  function forEachNeighbor(idx, size, fn) {
    const r = Math.floor(idx / size);
    const c = idx % size;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) fn(nr * size + nc);
      }
    }
  }

  // 1 = changed, 0 = already had that value, -1 = contradiction.
  function setCell(board, state, idx, value) {
    const prev = state.marks[idx];
    if (prev === value) return 0;
    if (prev !== UNKNOWN) return -1;

    const size = board.size;
    const r = Math.floor(idx / size);
    const c = idx % size;
    const g = board.regions[idx];

    state.rowUnknown[r]--;
    state.colUnknown[c]--;
    state.regUnknown[g]--;
    state.marks[idx] = value;

    if (value === STAR) {
      if (
        ++state.rowStars[r] > board.stars ||
        ++state.colStars[c] > board.stars ||
        ++state.regStars[g] > board.stars
      ) {
        return -1;
      }
    }
    return 1;
  }

  function checkStatus(board, state) {
    const size = board.size;
    let solved = true;
    for (let i = 0; i < size; i++) {
      if (
        state.rowStars[i] > board.stars ||
        state.rowStars[i] + state.rowUnknown[i] < board.stars ||
        state.colStars[i] > board.stars ||
        state.colStars[i] + state.colUnknown[i] < board.stars ||
        state.regStars[i] > board.stars ||
        state.regStars[i] + state.regUnknown[i] < board.stars
      ) {
        return "invalid";
      }
      if (state.rowStars[i] !== board.stars) solved = false;
      if (state.colStars[i] !== board.stars) solved = false;
      if (state.regStars[i] !== board.stars) solved = false;
    }

    for (let idx = 0; idx < board.total; idx++) {
      if (state.marks[idx] !== STAR) continue;
      let adjacent = false;
      forEachNeighbor(idx, size, (nb) => {
        if (state.marks[nb] === STAR) adjacent = true;
      });
      if (adjacent) return "invalid";
    }
    return solved ? "solved" : "ok";
  }

  function makeApplier(board, state) {
    let changed = false;
    let invalid = false;
    function set(idx, value) {
      const result = setCell(board, state, idx, value);
      if (result < 0) invalid = true;
      else if (result > 0) changed = true;
    }
    return {
      star(idx) {
        set(idx, STAR);
      },
      x(idx) {
        set(idx, X);
      },
      fail() {
        invalid = true;
      },
      result() {
        return { changed, invalid };
      },
    };
  }

  function applyStarNeighbors(board, state) {
    const app = makeApplier(board, state);
    for (let idx = 0; idx < board.total; idx++) {
      if (state.marks[idx] !== STAR) continue;
      forEachNeighbor(idx, board.size, (nb) => {
        const mark = state.marks[nb];
        if (mark === STAR) app.fail();
        else if (mark === UNKNOWN) app.x(nb);
      });
    }
    return app.result();
  }

  function applyContainers(board, state) {
    const app = makeApplier(board, state);
    const groups = [board.rowCells, board.colCells, board.regionCells];
    for (const list of groups) {
      for (let i = 0; i < board.size; i++) {
        const starsIn =
          list === board.rowCells ? state.rowStars[i] : list === board.colCells ? state.colStars[i] : state.regStars[i];
        const unknown =
          list === board.rowCells
            ? state.rowUnknown[i]
            : list === board.colCells
              ? state.colUnknown[i]
              : state.regUnknown[i];
        if (starsIn > board.stars || starsIn + unknown < board.stars) {
          app.fail();
          continue;
        }
        if (starsIn === board.stars) {
          for (const cell of list[i]) if (state.marks[cell] === UNKNOWN) app.x(cell);
        } else if (starsIn + unknown === board.stars) {
          for (const cell of list[i]) if (state.marks[cell] === UNKNOWN) app.star(cell);
        }
      }
    }
    return app.result();
  }

  function applyTwoByTwo(board, state) {
    const app = makeApplier(board, state);
    const size = board.size;
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const cells = [r * size + c, r * size + c + 1, (r + 1) * size + c, (r + 1) * size + c + 1];
        let stars = 0;
        for (const cell of cells) if (state.marks[cell] === STAR) stars++;
        if (stars > 1) {
          app.fail();
        } else if (stars === 1) {
          for (const cell of cells) if (state.marks[cell] === UNKNOWN) app.x(cell);
        }
      }
    }
    return app.result();
  }

  function applySingleCellRegion(board, state) {
    const app = makeApplier(board, state);
    if (board.stars !== 1) return app.result();
    for (let g = 0; g < board.size; g++) {
      const cells = board.regionCells[g];
      if (cells.length !== 1) continue;
      const cell = cells[0];
      if (state.marks[cell] === UNKNOWN) app.star(cell);
      else if (state.marks[cell] === X) app.fail();
    }
    return app.result();
  }

  function applyDominoCommonNeighbors(board, state) {
    const app = makeApplier(board, state);
    if (board.stars !== 1) return app.result();
    const size = board.size;
    for (let g = 0; g < board.size; g++) {
      const cells = board.regionCells[g];
      if (cells.length !== 2) continue;
      const a = cells[0];
      const b = cells[1];
      if (state.marks[a] !== UNKNOWN || state.marks[b] !== UNKNOWN) continue;
      const br = Math.floor(b / size);
      const bc = b % size;
      forEachNeighbor(a, size, (nb) => {
        if (state.marks[nb] !== UNKNOWN) return;
        const nr = Math.floor(nb / size);
        const nc = nb % size;
        if (Math.abs(nr - br) <= 1 && Math.abs(nc - bc) <= 1) app.x(nb);
      });
    }
    return app.result();
  }

  function applyThreeCellRegion(board, state) {
    const app = makeApplier(board, state);
    if (board.stars !== 2) return app.result();
    const size = board.size;
    for (let g = 0; g < board.size; g++) {
      const cells = board.regionCells[g];
      if (cells.length !== 3 || state.regStars[g] !== 0) continue;
      if (cells.some((cell) => state.marks[cell] !== UNKNOWN)) continue;
      const validPairs = [];
      for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
          const a = cells[i];
          const b = cells[j];
          const ar = Math.floor(a / size);
          const ac = a % size;
          const br = Math.floor(b / size);
          const bc = b % size;
          if (Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1) continue;
          validPairs.push([a, b]);
        }
      }
      if (!validPairs.length) {
        app.fail();
      } else if (validPairs.length === 1) {
        app.star(validPairs[0][0]);
        app.star(validPairs[0][1]);
      }
    }
    return app.result();
  }

  function enumeratePlacements(board, state, cells, needed) {
    const unknown = [];
    for (const cell of cells) if (state.marks[cell] === UNKNOWN) unknown.push(cell);
    if (needed <= 0 || unknown.length < needed) return [];

    const size = board.size;
    const combo = [];
    const placements = [];
    const rowAdd = new Uint8Array(size);
    const colAdd = new Uint8Array(size);
    const regAdd = new Uint8Array(size);

    function rec(start, depth) {
      if (depth === needed) {
        placements.push(combo.slice());
        return;
      }
      for (let i = start; i < unknown.length; i++) {
        const idx = unknown[i];
        const r = Math.floor(idx / size);
        const c = idx % size;
        const g = board.regions[idx];

        if (state.rowStars[r] + rowAdd[r] >= board.stars) continue;
        if (state.colStars[c] + colAdd[c] >= board.stars) continue;
        if (state.regStars[g] + regAdd[g] >= board.stars) continue;

        let bad = false;
        forEachNeighbor(idx, size, (nb) => {
          if (state.marks[nb] === STAR) bad = true;
        });
        if (bad) continue;

        for (const other of combo) {
          const or = Math.floor(other / size);
          const oc = other % size;
          if (Math.abs(r - or) <= 1 && Math.abs(c - oc) <= 1) {
            bad = true;
            break;
          }
        }
        if (bad) continue;

        combo.push(idx);
        rowAdd[r]++;
        colAdd[c]++;
        regAdd[g]++;
        rec(i + 1, depth + 1);
        combo.pop();
        rowAdd[r]--;
        colAdd[c]--;
        regAdd[g]--;
      }
    }

    rec(0, 0);
    return placements;
  }

  function containerDescriptors(board) {
    const out = [];
    for (let i = 0; i < board.size; i++) {
      out.push({ type: "row", index: i, cells: board.rowCells[i] });
      out.push({ type: "col", index: i, cells: board.colCells[i] });
      out.push({ type: "reg", index: i, cells: board.regionCells[i] });
    }
    return out;
  }

  function containerCounts(board, state, container) {
    if (container.type === "row") {
      return { stars: state.rowStars[container.index], unknown: state.rowUnknown[container.index] };
    }
    if (container.type === "col") {
      return { stars: state.colStars[container.index], unknown: state.colUnknown[container.index] };
    }
    return { stars: state.regStars[container.index], unknown: state.regUnknown[container.index] };
  }

  function applyLocalPlacements(board, state) {
    const app = makeApplier(board, state);
    const containers = containerDescriptors(board);
    for (const container of containers) {
      const counts = containerCounts(board, state, container);
      const needed = board.stars - counts.stars;
      if (needed <= 0) continue;
      if (counts.stars + counts.unknown < board.stars) {
        app.fail();
        continue;
      }
      const placements = enumeratePlacements(board, state, container.cells, needed);
      if (!placements.length) {
        app.fail();
        continue;
      }
      const placementCounts = new Uint16Array(board.total);
      for (const placement of placements) {
        for (const cell of placement) placementCounts[cell]++;
      }
      for (const cell of container.cells) {
        if (state.marks[cell] !== UNKNOWN) continue;
        if (placementCounts[cell] === placements.length) app.star(cell);
        else if (placementCounts[cell] === 0) app.x(cell);
      }
    }
    return app.result();
  }

  function applyLocalCommonNeighbors(board, state) {
    const app = makeApplier(board, state);
    const containers = containerDescriptors(board);
    const neighborCount = new Uint16Array(board.total);
    const seen = new Uint8Array(board.total);
    const touched = [];

    for (const container of containers) {
      const counts = containerCounts(board, state, container);
      const needed = board.stars - counts.stars;
      if (needed <= 0) continue;
      if (counts.stars + counts.unknown < board.stars) {
        app.fail();
        continue;
      }
      const placements = enumeratePlacements(board, state, container.cells, needed);
      if (!placements.length) {
        app.fail();
        continue;
      }
      for (const placement of placements) {
        touched.length = 0;
        for (const cell of placement) {
          forEachNeighbor(cell, board.size, (nb) => {
            if (!seen[nb]) {
              seen[nb] = 1;
              touched.push(nb);
            }
          });
        }
        for (const nb of touched) {
          neighborCount[nb]++;
          seen[nb] = 0;
        }
      }
      for (let idx = 0; idx < board.total; idx++) {
        if (state.marks[idx] === UNKNOWN && neighborCount[idx] === placements.length) app.x(idx);
      }
      neighborCount.fill(0);
    }
    return app.result();
  }


  function applyBandPlacements(board, state) {
    const app = makeApplier(board, state);
    const size = board.size;
    const stars = board.stars;

    for (const orientation of ["row", "col"]) {
      for (let start = 0; start < size - 1; start++) {
        const cellSet = [];
        if (orientation === "row") {
          for (let r = start; r <= start + 1; r++) {
            for (let c = 0; c < size; c++) cellSet.push(r * size + c);
          }
        } else {
          for (let c = start; c <= start + 1; c++) {
            for (let r = 0; r < size; r++) cellSet.push(r * size + c);
          }
        }

        const lineStars = [];
        for (let i = 0; i < 2; i++) {
          const index = start + i;
          lineStars.push(orientation === "row" ? state.rowStars[index] : state.colStars[index]);
        }
        const needs = lineStars.map((count) => stars - count);
        if (needs.some((need) => need < 0)) {
          app.fail();
          continue;
        }
        const needed = needs[0] + needs[1];
        if (needed === 0) continue;

        const unknown = [];
        for (const cell of cellSet) if (state.marks[cell] === UNKNOWN) unknown.push(cell);
        if (unknown.length < needed) {
          app.fail();
          continue;
        }

        const lineAdd = [0, 0];
        const otherAdd = new Uint8Array(size);
        const regAdd = new Uint8Array(size);
        const combo = [];
        const placements = [];

        function rec(pos, depth) {
          if (depth === needed) {
            placements.push(combo.slice());
            return;
          }
          for (let i = pos; i < unknown.length; i++) {
            const idx = unknown[i];
            const line = orientation === "row" ? Math.floor(idx / size) : idx % size;
            const li = line - start;
            const other = orientation === "row" ? idx % size : Math.floor(idx / size);
            const g = board.regions[idx];

            if (lineAdd[li] >= needs[li]) continue;
            if (orientation === "row") {
              if (state.colStars[other] + otherAdd[other] >= stars) continue;
            } else if (state.rowStars[other] + otherAdd[other] >= stars) continue;
            if (state.regStars[g] + regAdd[g] >= stars) continue;

            let bad = false;
            forEachNeighbor(idx, size, (nb) => {
              if (state.marks[nb] === STAR) bad = true;
            });
            if (bad) continue;

            for (const chosen of combo) {
              const cr = Math.floor(chosen / size);
              const cc = chosen % size;
              const nr = Math.floor(idx / size);
              const nc = idx % size;
              if (Math.abs(cr - nr) <= 1 && Math.abs(cc - nc) <= 1) {
                bad = true;
                break;
              }
            }
            if (bad) continue;

            combo.push(idx);
            lineAdd[li]++;
            otherAdd[other]++;
            regAdd[g]++;
            rec(i + 1, depth + 1);
            combo.pop();
            lineAdd[li]--;
            otherAdd[other]--;
            regAdd[g]--;
          }
        }

        rec(0, 0);
        if (!placements.length) {
          app.fail();
          continue;
        }

        const counts = new Uint16Array(board.total);
        for (const placement of placements) {
          for (const cell of placement) counts[cell]++;
        }
        for (const cell of cellSet) {
          if (state.marks[cell] !== UNKNOWN) continue;
          if (counts[cell] === placements.length) app.star(cell);
          else if (counts[cell] === 0) app.x(cell);
        }
      }
    }
    return app.result();
  }

  const RULES = [
    { name: "star-neighbors", level: 1, apply: applyStarNeighbors },
    { name: "single-cell-region", level: 1, k: [1], apply: applySingleCellRegion },
    { name: "container-counts", level: 1, apply: applyContainers },
    { name: "2x2-capacity", level: 1, apply: applyTwoByTwo },
    { name: "domino-footprint", level: 2, k: [1], apply: applyDominoCommonNeighbors },
    { name: "three-cell-region", level: 2, k: [2], apply: applyThreeCellRegion },
    { name: "local-placements", level: 2, apply: applyLocalPlacements },
    { name: "local-common-neighbors", level: 3, apply: applyLocalCommonNeighbors },
    { name: "two-line-band", level: 4, apply: applyBandPlacements },
  ];

  function packFor(stars, maxLevel) {
    const limit = maxLevel == null ? 3 : maxLevel;
    return RULES.filter((rule) => (!rule.k || rule.k.indexOf(stars) !== -1) && rule.level <= limit);
  }

  function failure(reason, level, cycles, used) {
    return { solved: false, reason, level, cycles, rules: used };
  }

  function solve(size, stars, regions, options) {
    const opts = options || {};
    const board = createBoard(size, stars, regions);
    const state = initState(board);
    const rules = opts.rules || packFor(stars, opts.maxLevel);
    const maxCycles = opts.maxCycles || 5000;
    const deadline = opts.deadline || 0;
    let level = 0;
    let cycles = 0;
    const used = {};

    while (true) {
      if (cycles > maxCycles || (deadline && (cycles & 63) === 0 && Date.now() > deadline)) {
        return failure("timeout", level, cycles, used);
      }
      const status = checkStatus(board, state);
      if (status === "invalid") return failure("invalid", level, cycles, used);
      if (status === "solved") {
        const solution = [];
        for (let idx = 0; idx < board.total; idx++) if (state.marks[idx] === STAR) solution.push(idx);
        return { solved: true, solution, level, cycles, rules: used };
      }

      let fired = null;
      for (const rule of rules) {
        const result = rule.apply(board, state);
        if (result.invalid) {
          const failed = failure("invalid", level, cycles, used);
          failed.rule = rule.name;
          return failed;
        }
        if (result.changed) {
          fired = rule;
          break;
        }
      }
      if (!fired) return failure("stuck", level, cycles, used);

      used[fired.name] = (used[fired.name] || 0) + 1;
      if (fired.level > level) level = fired.level;
      cycles++;
    }
  }

  // Wraps StarBattleCore.generatePuzzle so only unique puzzles that the
  // selected deduction pack can solve from scratch are returned.
  function generatePuzzle(options) {
    const C = root.StarBattleCore;
    if (!C) throw new Error("StarBattleCore is required");
    const opts = options || {};
    const stars = opts.stars || 1;
    const maxLevel = opts.maxLevel == null ? 3 : opts.maxLevel;
    const rules = packFor(stars, maxLevel);

    return C.generatePuzzle(
      Object.assign({}, opts, {
        allowFallback: false,
        accept(puzzle) {
          const result = solve(puzzle.size, puzzle.stars, puzzle.regions, {
            rules,
            maxCycles: opts.maxCycles || 5000,
            deadline: Date.now() + (opts.deductionTimeBudgetMs || 3000),
          });
          if (!result.solved) return false;
          const expected = new Set(puzzle.solution);
          if (result.solution.length !== puzzle.solution.length) return false;
          for (const cell of result.solution) if (!expected.has(cell)) return false;
          puzzle.deduction = {
            level: result.level,
            cycles: result.cycles,
            rules: result.rules,
            maxLevel,
            pack: stars === 1 ? "k1" : "k2",
          };
          return true;
        },
      })
    );
  }

  return {
    UNKNOWN,
    STAR,
    X,
    packFor,
    solve,
    generatePuzzle,
  };
});