/**
 * tests/smoke.mjs — no framework, no dependencies: `node tests/smoke.mjs`.
 *
 * The generator is the risky part of this game (a board that cannot be solved
 * is a dead level), so it is tested hard and from the outside: the tests only
 * use the public functions and re-derive every claim from the grid itself.
 */

import assert from 'node:assert/strict';
import { buildIndex, createBoard, findWords, neighbors, areAdjacent, reshuffleFiller, pickHint } from '../js/board.js';
import { normalize } from '../js/arabic.js';
import { levelConfig, RULES } from '../js/config.js';
import { createRng } from '../js/rng.js';
import { WORDS } from '../js/words.js';

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failures.push({ name, err });
  }
}

const index = buildIndex();

/* ------------------------------------------------------------------ */
/* dictionary                                                          */
/* ------------------------------------------------------------------ */

test('dictionary: every word is 3–6 Arabic letters', () => {
  for (const w of WORDS) {
    assert.ok(w.length >= 3 && w.length <= 6, `bad length: ${w}`);
    assert.match(w, /^[\u0621-\u064A]+$/, `non-Arabic letters: ${w}`);
  }
});

test('dictionary: normalization is stable and idempotent', () => {
  for (const w of WORDS) {
    const once = normalize(w);
    assert.equal(normalize(once), once, `not idempotent: ${w}`);
    assert.equal(once.length, w.length, `length changed: ${w}`);
  }
});

test('dictionary: hamza and ta-marbuta fold as documented', () => {
  assert.equal(normalize('أكل'), normalize('اكل'));
  assert.equal(normalize('مدرسة'), normalize('مدرسه'));
  assert.equal(normalize('مصطفى'), normalize('مصطفي'));
});

test('dictionary: no duplicate words after normalization', () => {
  const seen = new Set();
  for (const w of WORDS) {
    const n = normalize(w);
    assert.ok(!seen.has(n), `duplicate: ${w}`);
    seen.add(n);
  }
});

test('dictionary: every word is findable inside the index', () => {
  assert.equal(index.byNorm.size, WORDS.length);
  for (const w of WORDS) assert.ok(index.byNorm.has(normalize(w)));
});

/* ------------------------------------------------------------------ */
/* geometry                                                            */
/* ------------------------------------------------------------------ */

test('geometry: neighbour counts are right in the corners and centre', () => {
  assert.equal(neighbors(4, 0).length, 3);
  assert.equal(neighbors(4, 3).length, 3);
  assert.equal(neighbors(4, 4).length, 5);
  assert.equal(neighbors(4, 5).length, 8);
  assert.equal(neighbors(4, 10).length, 8);
  assert.equal(neighbors(4, 0).includes(5), true);
  assert.equal(neighbors(4, 0).includes(4), true);
  assert.equal(neighbors(4, 0).includes(2), false);
  assert.equal(areAdjacent(4, 0, 5), true);
  assert.equal(areAdjacent(4, 0, 1), true);
  assert.equal(areAdjacent(4, 0, 6), false);
  assert.equal(areAdjacent(4, 3, 4), false);
});

/* ------------------------------------------------------------------ */
/* boards                                                              */
/* ------------------------------------------------------------------ */

function assertBoardIsSound(board, level, seed) {
  const where = `level ${level.index} seed ${seed}`;
  assert.equal(board.cells.length, level.size * level.size, where);
  assert.ok(board.cells.every((c) => typeof c === 'string' && c.length === 1), where);
  assert.equal(board.goals.length, level.goals, `${where}: goal count`);

  for (const goal of board.goals) {
    // the path is a legal, connected, non-repeating run
    assert.equal(goal.path.length, goal.norm.length, `${where}: path length`);
    assert.equal(new Set(goal.path).size, goal.path.length, `${where}: repeated cell`);
    for (let i = 1; i < goal.path.length; i++) {
      assert.ok(areAdjacent(level.size, goal.path[i - 1], goal.path[i]), `${where}: broken path`);
    }
    // the letters on the board really spell it
    const spelled = goal.path.map((i) => normalize(board.cells[i])).join('');
    assert.equal(spelled, goal.norm, `${where}: letters do not spell ${goal.display}`);
    // and the search agrees it exists
    assert.ok(board.words.has(goal.norm), `${where}: ${goal.display} missing from search`);
  }
  // no duplicate goals
  assert.equal(new Set(board.goals.map((g) => g.norm)).size, board.goals.length, `${where}: dup goal`);
}

test('boards: every level 1–14 is solvable for 40 seeds', () => {
  for (let lvl = 1; lvl <= 14; lvl++) {
    const level = levelConfig(lvl);
    for (let seed = 1; seed <= 40; seed++) {
      const board = createBoard(level, seed * 7919 + lvl, index);
      assertBoardIsSound(board, level, seed);
    }
  }
});

test('boards: generation is deterministic for a seed', () => {
  const level = levelConfig(5);
  const a = createBoard(level, 12345, index);
  const b = createBoard(level, 12345, index);
  assert.deepEqual(a.cells, b.cells);
  assert.deepEqual(
    a.goals.map((g) => g.display),
    b.goals.map((g) => g.display)
  );
});

test('boards: different seeds give different boards', () => {
  const level = levelConfig(3);
  const seen = new Set();
  for (let seed = 0; seed < 20; seed++) seen.add(createBoard(level, seed, index).cells.join(''));
  assert.ok(seen.size >= 18, `only ${seen.size}/20 distinct boards`);
});

test('boards: the search finds at least as many words as there are goals', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const board = createBoard(levelConfig(6), seed, index);
    assert.ok(board.words.size >= board.goals.length);
    assert.ok(board.bonusCount >= 0);
  }
});

test('boards: reshuffle keeps the goals solvable and keeps the letter set', () => {
  const level = levelConfig(6);
  const board = createBoard(level, 4242, index);
  const before = [...board.cells].sort().join('');
  reshuffleFiller(board, index, createRng(9));
  assert.equal([...board.cells].sort().join(''), before, 'letters changed');
  for (const goal of board.goals) {
    const spelled = goal.path.map((i) => normalize(board.cells[i])).join('');
    assert.equal(spelled, goal.norm);
    assert.ok(board.words.has(goal.norm));
  }
});

test('boards: a hint always targets an unfound goal', () => {
  const board = createBoard(levelConfig(4), 77, index);
  const rng = createRng(1);
  board.goals[0].found = true;
  for (let i = 0; i < 20; i++) {
    const hint = pickHint(board, rng);
    assert.ok(hint && !hint.found);
  }
  board.goals.forEach((g) => (g.found = true));
  assert.equal(pickHint(board, rng), null);
});

test('boards: a full search of a 6×6 board is fast enough for one frame', () => {
  const level = levelConfig(8);
  const board = createBoard(level, 2024, index);
  const started = performance.now();
  for (let i = 0; i < 10; i++) findWords(board.cells, board.size, index);
  const perBoard = (performance.now() - started) / 10;
  assert.ok(perBoard < 16, `search took ${perBoard.toFixed(2)}ms per board`);
});

/* ------------------------------------------------------------------ */
/* tuning                                                              */
/* ------------------------------------------------------------------ */

test('levels: curve rises then plateaus, never below the floor', () => {
  let prev = 0;
  for (let n = 1; n <= 30; n++) {
    const c = levelConfig(n);
    assert.ok(c.size >= 4 && c.size <= 6);
    assert.ok(c.goals >= 3 && c.goals <= 7);
    assert.ok(c.seconds >= 60);
    assert.ok(c.goals >= prev, `goals dropped at level ${n}`);
    prev = c.goals;
  }
  assert.equal(levelConfig(1).size, 4);
  assert.equal(levelConfig(30).size, 6);
});

test('scoring: longer words are worth more', () => {
  const p = RULES.pointsByLength;
  assert.ok(p[3] < p[4] && p[4] < p[5] && p[5] < p[6]);
});

/* ------------------------------------------------------------------ */

if (failures.length) {
  for (const f of failures) {
    console.error(`✗ ${f.name}`);
    console.error(`  ${f.err && f.err.message}`);
  }
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`✓ ${passed} tests passed`);
