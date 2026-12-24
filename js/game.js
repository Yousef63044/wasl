/**
 * game.js — rules, scoring and the level lifecycle.
 *
 * This module owns *what happens* and nothing about how it looks or sounds:
 * it emits events, the UI listens. That split is why the rules can be read in
 * one screen and tested without a browser.
 *
 *   newRun() → beginLevel(n) → [submit(path) …] → level:complete → beginLevel(n+1)
 *                              ↘ time runs out → over
 */

import { levelConfig, RULES } from './config.js';
import { buildIndex, createBoard, pickHint, reshuffleFiller } from './board.js';
import { createRng, newSeed } from './rng.js';
import { normalize } from './arabic.js';

export class Game {
  constructor({ handlers = {} } = {}) {
    this.handlers = handlers;
    this.index = buildIndex();
    this.phase = 'menu';
    this.level = 1;
    this.score = 0;
    this.best = 0;
    this.board = null;
    this.timeLeft = 0;
    this.timeTotal = 1;
    this.combo = 1;
    this.lastFindAt = -Infinity;
    this.hintsLeft = RULES.hintsPerLevel;
    this.foundBonus = [];
    this.wordsThisRun = 0;
    this.paused = false;
  }

  on(type, fn) {
    this.handlers[type] = fn;
    return this;
  }

  emit(type, payload) {
    const fn = this.handlers[type];
    if (fn) fn(payload);
  }

  /* -------------------------------------------------------------- */
  /* lifecycle                                                       */
  /* -------------------------------------------------------------- */

  newRun(best = 0) {
    this.score = 0;
    this.best = best;
    this.wordsThisRun = 0;
    this.level = 1;
    this.beginLevel(1);
  }

  beginLevel(n) {
    this.level = n;
    const config = levelConfig(n);
    this.board = createBoard(config, newSeed(), this.index);
    this.timeTotal = config.seconds * 1000;
    this.timeLeft = this.timeTotal;
    this.combo = 1;
    this.lastFindAt = -Infinity;
    this.hintsLeft = RULES.hintsPerLevel;
    this.foundBonus = [];
    this.phase = 'playing';
    this.paused = false;
    this.emit('level:start', { level: n, config, board: this.board, hints: this.hintsLeft });
  }

  /** Called once per animation frame with the frame's delta in ms. */
  update(dt) {
    if (this.phase !== 'playing' || this.paused) return;
    const before = this.timeLeft;
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    // combo decay: the multiplier is only alive inside the window
    if (this.combo > 1 && performance.now() - this.lastFindAt > RULES.comboWindowMs) {
      this.combo = 1;
      this.emit('combo', { combo: 1 });
    }

    const beforeSec = Math.ceil(before / 1000);
    const nowSec = Math.ceil(this.timeLeft / 1000);
    if (nowSec !== beforeSec) {
      this.emit('tick', { seconds: nowSec, critical: nowSec <= RULES.criticalSeconds });
    }
    if (this.timeLeft <= 0) this.endRun();
  }

  endRun() {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.emit('over', {
      score: this.score,
      level: this.level,
      words: this.wordsThisRun,
      best: Math.max(this.best, this.score),
      newBest: this.score > this.best,
    });
  }

  nextLevel() {
    if (this.phase !== 'level') return;
    this.beginLevel(this.level + 1);
  }

  /* -------------------------------------------------------------- */
  /* the core interaction                                            */
  /* -------------------------------------------------------------- */

  /**
   * Grade a path the player drew.
   * @returns {{ok:boolean, reason?:string, kind?:string, word?:string, points?:number, combo?:number, goal?:object}}
   */
  submit(path) {
    if (this.phase !== 'playing' || !this.board || path.length < 1) {
      return { ok: false, reason: 'inactive' };
    }
    const letters = path.map((i) => this.board.cells[i]);
    const norm = normalize(letters.join(''));

    if (norm.length < RULES.minWordLength) return { ok: false, reason: 'short', norm };

    const goal = this.board.goals.find((g) => g.norm === norm);
    if (goal && goal.found) return { ok: false, reason: 'repeat', norm };
    if (!goal && this.foundBonus.some((w) => w.norm === norm)) {
      return { ok: false, reason: 'repeat', norm };
    }
    if (!this.board.words.has(norm)) return { ok: false, reason: 'unknown', norm };

    const now = performance.now();
    this.combo =
      now - this.lastFindAt <= RULES.comboWindowMs
        ? Math.min(RULES.maxCombo, this.combo + 1)
        : 1;
    this.lastFindAt = now;

    const base = RULES.pointsByLength[norm.length] || RULES.pointsByLength[3];
    const kind = goal ? 'goal' : 'bonus';
    const points = Math.round(base * (goal ? 1 : RULES.bonusWordFactor) * this.combo);

    const display = goal ? goal.display : this.index.byNorm.get(norm) || letters.join('');

    this.score += points;
    this.wordsThisRun += 1;

    if (goal) goal.found = true;
    else this.foundBonus.push({ norm, display, points });

    const done = this.board.goals.every((g) => g.found);
    const result = {
      ok: true,
      kind,
      norm,
      word: display,
      points,
      combo: this.combo,
      score: this.score,
      done,
      path: path.slice(),
    };

    this.emit('word', result);
    if (done) this.completeLevel();
    return result;
  }

  completeLevel() {
    const timeBonus = Math.floor(this.timeLeft / 1000) * RULES.timeBonusPerSecond;
    this.score += timeBonus;
    this.phase = 'level';
    this.emit('level:complete', {
      level: this.level,
      timeBonus,
      score: this.score,
      words: this.wordsThisRun,
      best: Math.max(this.best, this.score),
      newBest: this.score > this.best,
    });
  }

  /* -------------------------------------------------------------- */
  /* assists                                                         */
  /* -------------------------------------------------------------- */

  hint() {
    if (this.phase !== 'playing' || this.hintsLeft <= 0) return null;
    const goal = pickHint(this.board, createRng(newSeed()));
    if (!goal) return null;
    this.hintsLeft -= 1;
    this.emit('hint', { hints: this.hintsLeft, path: goal.path });
    return goal;
  }

  shuffle() {
    if (this.phase !== 'playing') return null;
    reshuffleFiller(this.board, this.index, createRng(newSeed()));
    this.emit('shuffle', { board: this.board });
    return this.board;
  }

  setPaused(on) {
    this.paused = on;
  }

  /** The word the player is currently tracing, for the trail display. */
  currentWord(path) {
    if (!this.board) return '';
    return path.map((i) => this.board.cells[i]).join('');
  }
}
