/**
 * ui.js — the DOM layer: HUD, word slots, screens, toast.
 *
 * The canvas only ever draws the board. Everything made of text is real DOM,
 * which keeps Arabic shaping, font fallback and accessibility in the hands of
 * the browser instead of re-implementing them on a canvas.
 */

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.el = {
      score: $('score'),
      best: $('best'),
      level: $('levelChip'),
      combo: $('comboChip'),
      timer: document.querySelector('.timer'),
      timerFill: $('timerFill'),
      trailWord: $('trailWord'),
      trail: $('trail'),
      trailHint: $('trailHint'),
      slots: $('slots'),
      hintBtn: $('hintBtn'),
      hintCount: $('hintCount'),
      shuffleBtn: $('shuffleBtn'),
      soundBtn: $('soundBtn'),
      menuBtn: $('menuBtn'),
      screens: $('screens'),
      toast: $('toast'),
      live: $('boardLive'),
      startBest: $('startBest'),
      startLevel: $('startLevel'),
      levelSub: $('levelSub'),
      levelWords: $('levelWords'),
      levelTimeBonus: $('levelTimeBonus'),
      levelTotal: $('levelTotal'),
      overSub: $('overSub'),
      overScore: $('overScore'),
      overBest: $('overBest'),
      overWords: $('overWords'),
      hintDefault: 'اسحب على الحروف المتجاورة لتكوين كلمة',
    };
    this.shownScore = 0;
    this.scoreRaf = 0;
    this.slotEls = [];
    this.toastTimer = 0;
  }

  /* ---------------------------------------------------------------- */
  /* HUD                                                               */
  /* ---------------------------------------------------------------- */

  setScore(value, { animate = true } = {}) {
    cancelAnimationFrame(this.scoreRaf);
    const from = this.shownScore;
    const to = value;
    if (!animate || from === to) {
      this.shownScore = to;
      this.el.score.textContent = to;
      return;
    }
    const t0 = performance.now();
    const dur = 420;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      this.shownScore = Math.round(from + (to - from) * eased);
      this.el.score.textContent = this.shownScore;
      if (p < 1) this.scoreRaf = requestAnimationFrame(step);
    };
    this.scoreRaf = requestAnimationFrame(step);
  }

  bumpScore() {
    const el = this.el.score;
    el.classList.remove('is-bump');
    void el.offsetWidth;
    el.classList.add('is-bump');
  }

  setBest(value) {
    this.el.best.textContent = value;
  }

  setLevel(n) {
    this.el.level.textContent = `المستوى ${n}`;
  }

  setCombo(n) {
    const el = this.el.combo;
    if (n > 1) {
      el.textContent = `×${n}`;
      el.hidden = false;
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
    } else {
      el.hidden = true;
    }
  }

  setTime(left, total) {
    const p = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
    this.el.timerFill.style.transform = `scaleX(${p})`;
    const critical = left <= 12000;
    this.el.timerFill.classList.toggle('is-low', p < 0.35);
    this.el.timerFill.classList.toggle('is-critical', critical && p > 0);
    this.el.timer.setAttribute('aria-valuenow', String(Math.round(p * 100)));
  }

  setHints(n) {
    this.el.hintCount.textContent = n;
    this.el.hintBtn.disabled = n <= 0;
  }

  /* ---------------------------------------------------------------- */
  /* trail + slots                                                     */
  /* ---------------------------------------------------------------- */

  setTrail(word, state = '') {
    const el = this.el.trailWord;
    const hasWord = Boolean(word);
    el.textContent = word || '';
    el.classList.remove('is-good', 'is-bad');
    if (state) el.classList.add(state);
    el.hidden = !hasWord;
    this.el.trailHint.hidden = hasWord;
    this.el.trailHint.textContent = this.el.hintDefault;
    this.el.trail.classList.toggle('is-empty', !hasWord);
  }

  setGoals(goals) {
    const frag = document.createDocumentFragment();
    this.slotEls = goals.map((goal) => {
      const el = document.createElement('span');
      el.className = 'slot';
      const dots = document.createElement('span');
      dots.className = 'slot__dots';
      dots.textContent = '•'.repeat(goal.norm.length);
      const word = document.createElement('span');
      word.className = 'slot__word';
      word.textContent = goal.display;
      word.hidden = true;
      el.append(dots, word);
      frag.append(el);
      return el;
    });
    this.el.slots.replaceChildren(frag);
  }

  markGoal(index) {
    const el = this.slotEls[index];
    if (!el) return;
    el.classList.add('is-found');
    el.querySelector('.slot__dots').hidden = true;
    el.querySelector('.slot__word').hidden = false;
  }

  addBonus(word) {
    const el = document.createElement('span');
    el.className = 'slot is-bonus';
    const text = document.createElement('span');
    text.textContent = word;
    el.append(text);
    this.el.slots.append(el);
    el.animate?.(
      [
        { transform: 'scale(0.7)', opacity: 0 },
        { transform: 'scale(1.05)', opacity: 1 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 320, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }
    );
  }

  /* ---------------------------------------------------------------- */
  /* screens                                                           */
  /* ---------------------------------------------------------------- */

  showScreen(name) {
    for (const el of this.el.screens.querySelectorAll('.screen')) {
      const active = el.dataset.screen === name;
      if (active) {
        el.hidden = false;
        requestAnimationFrame(() => el.classList.add('is-active'));
      } else if (!el.hidden) {
        el.classList.remove('is-active');
        const done = () => {
          if (!el.classList.contains('is-active')) el.hidden = true;
        };
        setTimeout(done, 340);
      }
    }
  }

  hideScreens() {
    this.showScreen(null);
  }

  showLevelComplete({ level, timeBonus, score, words }) {
    this.el.levelSub.textContent = `أكملت المستوى ${level}`;
    this.el.levelWords.textContent = words;
    this.el.levelTimeBonus.textContent = timeBonus;
    this.el.levelTotal.textContent = score;
    this.showScreen('level');
  }

  showGameOver({ score, best, words, level }) {
    this.el.overSub.textContent = `وصلت إلى المستوى ${level}`;
    this.el.overScore.textContent = score;
    this.el.overBest.textContent = best;
    this.el.overWords.textContent = words;
    this.showScreen('over');
  }

  toast(message, ms = 1500) {
    const el = this.el.toast;
    el.textContent = message;
    el.classList.add('is-on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('is-on'), ms);
  }

  announce(text) {
    this.el.live.textContent = text;
  }
}
