/**
 * main.js — the wiring.
 *
 * Everything else is a module with one job. This file is the only place that
 * knows about all of them: it loads the saved profile, builds the objects,
 * connects the game's events to the canvas and the DOM, and owns the loop's
 * per-frame hook.
 */

import { Game } from './game.js';
import { BoardRenderer } from './render.js';
import { PathInput } from './input.js';
import { UI } from './ui.js';
import { AudioKit } from './audio.js';
import { createBoard } from './board.js';
import { levelConfig, RULES } from './config.js';
import { newSeed } from './rng.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);

const ui = new UI();
const save = store.load();

const audio = new AudioKit(save.settings.sound);
const renderer = new BoardRenderer($('board'), { reduceMotion: save.settings.motion });
const game = new Game();

let pendingWords = 0;
let trailTimer = 0;

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function vibrate(ms) {
  if (!save.settings.haptics) return;
  if (navigator.vibrate) navigator.vibrate(ms);
}

function persist(patch = {}) {
  Object.assign(
    save,
    store.save({
      best: Math.max(save.best, game.score),
      bestLevel: Math.max(save.bestLevel, game.level),
      totalWords: save.totalWords + pendingWords,
      runs: save.runs,
      ...patch,
    })
  );
  pendingWords = 0;
  ui.setBest(save.best);
}

function clearTrailSoon(ms = 1100) {
  clearTimeout(trailTimer);
  trailTimer = setTimeout(() => {
    if (!input.path.length) ui.setTrail('');
  }, ms);
}

/* ------------------------------------------------------------------ */
/* game events                                                         */
/* ------------------------------------------------------------------ */

game.on('level:start', ({ level, board, hints }) => {
  renderer.keepAlive = true;
  renderer.setBoard(board);
  input.reset();
  ui.setGoals(board.goals);
  ui.setLevel(level);
  ui.setHints(hints);
  ui.setScore(game.score, { animate: false });
  ui.setCombo(1);
  ui.setTrail('');
  ui.setTime(game.timeTotal, game.timeTotal);
  ui.hideScreens();
});

game.on('word', (res) => {
  const goalIndex = game.board.goals.findIndex((g) => g.norm === res.norm);
  const last = res.path[res.path.length - 1];

  res.path.forEach((cell) => renderer.pop(cell));
  renderer.burst(last, res.kind === 'goal' ? 16 : 10);
  renderer.float(last, `+${res.points}`);
  ui.setScore(res.score);
  ui.bumpScore();
  ui.setCombo(res.combo);
  ui.setTrail(res.word, 'is-good');
  ui.announce(`${res.word}، ${res.points} نقطة`);
  clearTrailSoon();

  if (goalIndex >= 0) ui.markGoal(goalIndex);
  else ui.addBonus(res.word);

  pendingWords += 1;
  vibrate(res.kind === 'goal' ? 12 : 8);
  if (res.kind === 'goal') {
    audio.good(res.word.length);
  } else {
    audio.bonus();
    ui.toast(`كلمة إضافية: ${res.word} · +${res.points}`);
  }
});

game.on('level:complete', (res) => {
  renderer.keepAlive = false;
  renderer.confetti();
  audio.level();
  persist();
  ui.setScore(res.score, { animate: false });
  setTimeout(() => ui.showLevelComplete(res), 520);
});

game.on('over', (res) => {
  renderer.keepAlive = false;
  audio.over();
  persist();
  ui.setScore(res.score, { animate: false });
  setTimeout(() => ui.showGameOver(res), 460);
});

game.on('hint', ({ hints, path }) => {
  ui.setHints(hints);
  renderer.showHint(path);
  ui.toast('إحدى الكلمات المخبأة مضاءة الآن', 1600);
});

game.on('tick', ({ critical }) => {
  if (critical && game.timeLeft > 0) audio.tick();
});

game.on('combo', ({ combo }) => ui.setCombo(combo));

/* ------------------------------------------------------------------ */
/* input                                                               */
/* ------------------------------------------------------------------ */

const input = new PathInput({
  canvas: $('board'),
  renderer,
  onPick: (i) => audio.pick(i),
  onChange: (letters) => {
    ui.setTrail(letters);
    if (letters.length >= RULES.minWordLength) ui.announce(letters);
  },
  onCommit: (path) => {
    const res = game.submit(path);
    if (res.ok) return;

    if (res.reason === 'unknown') {
      renderer.shake();
      audio.bad();
      vibrate(30);
      ui.setTrail(res.norm || '', 'is-bad');
      clearTrailSoon(700);
    } else if (res.reason === 'repeat') {
      ui.toast('وجدت هذه الكلمة بالفعل', 1200);
      ui.setTrail('');
    } else if (res.reason === 'short') {
      ui.toast('الكلمة قصيرة جدًا — ثلاث حروف على الأقل', 1400);
      ui.setTrail('');
    }
  },
});

renderer.onFrame = (dt) => {
  if (game.phase === 'playing') {
    game.update(dt);
    ui.setTime(game.timeLeft, game.timeTotal);
  }
};

/* ------------------------------------------------------------------ */
/* buttons                                                             */
/* ------------------------------------------------------------------ */

function startRun() {
  audio.unlock();
  game.newRun(save.best);
  save.runs += 1;
  store.save({ runs: save.runs });
}

$('playBtn').addEventListener('click', startRun);
$('nextBtn').addEventListener('click', () => game.nextLevel());
$('retryBtn').addEventListener('click', startRun);

$('homeBtn').addEventListener('click', () => {
  game.phase = 'menu';
  renderer.keepAlive = false;
  ui.el.startBest.textContent = save.best;
  ui.el.startLevel.textContent = save.bestLevel;
  ui.showScreen('start');
  previewBoard();
});

$('hintBtn').addEventListener('click', () => {
  audio.unlock();
  const goal = game.hint();
  if (!goal) ui.toast('لا توجد تلميحات متبقية', 1400);
});

$('shuffleBtn').addEventListener('click', () => {
  audio.unlock();
  const board = game.shuffle();
  if (!board) return;
  renderer.setBoard(board);
  ui.toast('تم خلط الحروف', 1100);
  audio.pick(2);
});

$('menuBtn').addEventListener('click', () => {
  game.setPaused(true);
  openSettings();
});

$('soundBtn').addEventListener('click', () => toggleSound(!save.settings.sound));

/* ------------------------------------------------------------------ */
/* settings                                                            */
/* ------------------------------------------------------------------ */

function paintSound() {
  const on = save.settings.sound;
  ui.el.soundBtn.setAttribute('aria-pressed', String(on));
  ui.el.soundBtn.setAttribute('aria-label', on ? 'كتم الصوت' : 'تشغيل الصوت');
  $('optSound').checked = on;
}

function toggleSound(on) {
  save.settings.sound = on;
  audio.setEnabled(on);
  if (on) {
    audio.unlock();
    audio.pick(1);
  }
  store.save({ settings: save.settings });
  paintSound();
}

function openSettings() {
  $('optHaptics').checked = save.settings.haptics;
  $('optMotion').checked = save.settings.motion;
  paintSound();
  ui.showScreen('settings');
}

function settingsOpen() {
  return $('screen-settings').classList.contains('is-active');
}

function closeSettings() {
  if (!settingsOpen()) return;
  ui.hideScreens();
  game.setPaused(false);
  renderer.invalidate();
}

$('closeSettings').addEventListener('click', closeSettings);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSettings();
});

$('optSound').addEventListener('change', (e) => toggleSound(e.target.checked));

$('optHaptics').addEventListener('change', (e) => {
  save.settings.haptics = e.target.checked;
  store.save({ settings: save.settings });
  if (e.target.checked) vibrate(20);
});

$('optMotion').addEventListener('change', (e) => {
  save.settings.motion = e.target.checked;
  renderer.reduceMotion = e.target.checked;
  document.documentElement.dataset.motion = e.target.checked ? 'reduced' : '';
  store.save({ settings: save.settings });
});

$('resetBtn').addEventListener('click', () => {
  const btn = $('resetBtn');
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = 'اضغط مرة أخرى للتأكيد';
    setTimeout(() => {
      btn.dataset.armed = '0';
      btn.textContent = 'تصفير التقدّم';
    }, 3200);
    return;
  }
  Object.assign(save, store.reset());
  renderer.reduceMotion = save.settings.motion;
  document.documentElement.dataset.motion = save.settings.motion ? 'reduced' : '';
  btn.dataset.armed = '0';
  btn.textContent = 'تصفير التقدّم';
  ui.setBest(0);
  ui.el.startBest.textContent = '0';
  ui.el.startLevel.textContent = '1';
  audio.setEnabled(save.settings.sound);
  paintSound();
  ui.toast('تم تصفير التقدّم', 1600);
});

/* ------------------------------------------------------------------ */
/* lifecycle                                                           */
/* ------------------------------------------------------------------ */

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    game.setPaused(true);
    persist();
  } else {
    game.setPaused(false);
    renderer.invalidate();
  }
});

window.addEventListener('pagehide', () => persist());

// an audio context can only start inside a user gesture
['pointerdown', 'keydown', 'touchstart'].forEach((type) =>
  window.addEventListener(type, () => audio.unlock(), { once: true, passive: true })
);

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

function previewBoard() {
  const board = createBoard(levelConfig(1), newSeed(), game.index);
  renderer.setBoard(board);
  ui.setGoals(board.goals);
  ui.setLevel(1);
}

function boot() {
  document.documentElement.dataset.motion = save.settings.motion ? 'reduced' : '';
  ui.el.startBest.textContent = save.best;
  ui.el.startLevel.textContent = save.bestLevel;
  ui.setBest(save.best);
  ui.setScore(0, { animate: false });
  ui.setHints(RULES.hintsPerLevel);
  ui.setTime(1, 1);
  paintSound();

  renderer.mount(document.querySelector('.stage'));
  previewBoard();
  ui.showScreen('start');

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => renderer.invalidate());
  }
}

// `?debug` exposes the live objects for the console and for the screenshot
// tool in tools/shoot.mjs. It changes nothing about how the game behaves.
if (new URLSearchParams(location.search).has('debug')) {
  window.__wasl = { game, renderer, ui, input, audio, store, save };
}

boot();
