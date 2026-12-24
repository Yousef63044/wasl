/**
 * board.js — the generator and the word search.
 *
 * A level is a grid of Arabic letters plus a set of *goal words* that are
 * guaranteed to be on it. Nothing is guessed: every goal word is physically
 * placed on the board by a random walk, and its path is stored, so the hint
 * system and the level-complete condition are exact rather than approximate.
 *
 * Everything here is pure: same seed in, same board out. That is what makes
 * tests/ smoke-testable without a browser.
 */

import { createRng } from './rng.js';
import { normalize } from './arabic.js';
import { WORDS } from './words.js';
import { RULES } from './config.js';

const MIN_LEN = RULES.minWordLength;
const MAX_LEN = RULES.maxWordLength;

/* ------------------------------------------------------------------ */
/* dictionary index                                                    */
/* ------------------------------------------------------------------ */

/**
 * Builds the lookup structures once per session:
 *  - byNorm   normalized word → canonical spelling
 *  - prefixes every prefix of every word (length 1..n), used to prune the
 *             depth-first search the moment a path stops spelling anything
 *  - weights  letter frequency of the dictionary, used to fill empty cells
 *             with plausible Arabic rather than uniform noise
 */
export function buildIndex() {
  const byNorm = new Map();
  const prefixes = new Set();
  const counts = new Map();

  for (const word of WORDS) {
    const norm = normalize(word);
    if (norm.length < MIN_LEN || norm.length > MAX_LEN) continue;
    if (!byNorm.has(norm)) byNorm.set(norm, word);
    for (let i = 1; i <= norm.length; i++) prefixes.add(norm.slice(0, i));
    for (const ch of norm) counts.set(ch, (counts.get(ch) || 0) + 1);
  }

  const chars = [...counts.keys()];
  const cumulative = [];
  let running = 0;
  for (const ch of chars) {
    running += counts.get(ch);
    cumulative.push(running);
  }

  return { byNorm, prefixes, chars, cumulative, total: running };
}

function sampleLetter(rng, index) {
  const roll = rng.next() * index.total;
  let lo = 0;
  let hi = index.cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (index.cumulative[mid] < roll) lo = mid + 1;
    else hi = mid;
  }
  return index.chars[lo];
}

/* ------------------------------------------------------------------ */
/* geometry                                                            */
/* ------------------------------------------------------------------ */

/** Indices of the up-to-8 cells touching `i`. */
export function neighbors(size, i) {
  const row = Math.floor(i / size);
  const col = i % size;
  const out = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || c < 0 || r >= size || c >= size) continue;
      out.push(r * size + c);
    }
  }
  return out;
}

export function areAdjacent(size, a, b) {
  if (a === b) return false;
  const ar = Math.floor(a / size);
  const ac = a % size;
  const br = Math.floor(b / size);
  const bc = b % size;
  return Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1;
}

/* ------------------------------------------------------------------ */
/* placement                                                           */
/* ------------------------------------------------------------------ */

/**
 * Tries to lay `word` on the grid as a contiguous path of adjacent cells.
 * A cell that already holds the same letter may be reused, so long words can
 * cross short ones the way they do in a crossword.
 */
function tryPlace(cells, size, word, rng) {
  const letters = [...word];
  for (let attempt = 0; attempt < 60; attempt++) {
    const start = rng.int(cells.length);
    if (cells[start] !== null && cells[start] !== letters[0]) continue;

    const path = [start];
    const used = new Set([start]);
    let ok = true;

    for (let i = 1; i < letters.length; i++) {
      const options = neighbors(size, path[i - 1]).filter(
        (j) => !used.has(j) && (cells[j] === null || cells[j] === letters[i])
      );
      if (!options.length) {
        ok = false;
        break;
      }
      const next = options[rng.int(options.length)];
      path.push(next);
      used.add(next);
    }
    if (!ok) continue;

    for (let i = 0; i < path.length; i++) cells[path[i]] = letters[i];
    return path;
  }
  return null;
}

/** Interleave long and short candidates so boards are not all 3-letter words. */
function candidateOrder(pool, rng) {
  const long = [];
  const short = [];
  for (const w of pool) (w.length >= 4 ? long : short).push(w);
  rng.shuffle(long);
  rng.shuffle(short);
  const order = [];
  while (long.length || short.length) {
    if (long.length && (order.length % 2 === 0 || !short.length)) order.push(long.pop());
    else if (short.length) order.push(short.pop());
    else order.push(long.pop());
  }
  return order;
}

/* ------------------------------------------------------------------ */
/* full word search                                                    */
/* ------------------------------------------------------------------ */

/**
 * Every dictionary word that can be traced on this board.
 * Depth-first with prefix pruning, so it stays in the low milliseconds on a
 * 6×6 grid. `budget` is a hard stop so a pathological board can never freeze
 * the frame.
 */
export function findWords(cells, size, index, budget = 150000) {
  const words = new Map();
  const maxLen = Math.min(MAX_LEN, size);
  const normCells = cells.map((c) => normalize(c));
  let nodes = 0;

  const walk = (i, path, word, visited) => {
    if (++nodes > budget) return;
    if (word.length >= MIN_LEN && index.byNorm.has(word) && !words.has(word)) {
      words.set(word, path.slice());
    }
    if (word.length >= maxLen) return;
    for (const j of neighbors(size, i)) {
      if (visited.has(j)) continue;
      const next = word + normCells[j];
      if (!index.prefixes.has(next)) continue;
      visited.add(j);
      path.push(j);
      walk(j, path, next, visited);
      path.pop();
      visited.delete(j);
    }
  };

  for (let i = 0; i < cells.length; i++) walk(i, [i], normCells[i], new Set([i]));
  return words;
}

/* ------------------------------------------------------------------ */
/* board                                                               */
/* ------------------------------------------------------------------ */

/**
 * @param {{index:number,size:number,goals:number}} level
 * @param {number} seed
 * @param {object} index  from buildIndex()
 */
export function createBoard(level, seed, index) {
  const rng = createRng(seed);
  const size = level.size;
  const cells = new Array(size * size).fill(null);
  const maxLen = Math.min(MAX_LEN, size);

  const pool = [...index.byNorm.values()].filter(
    (w) => w.length >= MIN_LEN && w.length <= maxLen
  );
  const order = candidateOrder(pool, rng);

  const goals = [];
  const used = new Set();
  for (const word of order) {
    if (goals.length >= level.goals) break;
    const norm = normalize(word);
    if (used.has(norm)) continue;
    const path = tryPlace(cells, size, word, rng);
    if (!path) continue;
    goals.push({ display: word, norm, path, found: false });
    used.add(norm);
  }

  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) cells[i] = sampleLetter(rng, index);
  }

  const words = findWords(cells, size, index);

  return {
    level: level.index,
    size,
    seed,
    cells,
    goals,
    words,
    bonusCount: [...words.keys()].filter((n) => !used.has(n)).length,
  };
}

/** Swap the filler letters around without touching the goal words. */
export function reshuffleFiller(board, index, rng) {
  const fixed = new Set();
  for (const g of board.goals) for (const i of g.path) fixed.add(i);

  const movable = [];
  for (let i = 0; i < board.cells.length; i++) if (!fixed.has(i)) movable.push(i);

  const letters = movable.map((i) => board.cells[i]);
  rng.shuffle(letters);
  movable.forEach((i, k) => {
    board.cells[i] = letters[k];
  });

  board.words = findWords(board.cells, board.size, index);
  return board;
}

/** An unfound goal, chosen at random — the hint target. */
export function pickHint(board, rng) {
  const open = board.goals.filter((g) => !g.found);
  if (!open.length) return null;
  return open[rng.int(open.length)];
}
