/**
 * render.js — the canvas layer.
 *
 * One canvas draws the board, the glowing path the finger traces, the tiles'
 * entrance, particles and floating scores. Every animation stores the moment
 * it started and is a pure function of `now`, so a dropped frame never leaves
 * an animation half-finished.
 *
 * The loop sleeps: it stops requesting frames as soon as nothing is moving
 * and no level is in progress, and `invalidate()` restarts it on any change.
 */

import { COLORS, TIMING } from './config.js';

const LETTER_FONT = 'Amiri, "Noto Naskh Arabic", "Traditional Arabic", serif';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export class BoardRenderer {
  constructor(canvas, { reduceMotion = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.reduceMotion = reduceMotion;

    this.board = null;
    this.path = [];
    this.pointer = null;
    this.dragging = false;

    this.particles = [];
    this.floats = [];
    this.pops = new Map();
    this.hint = null;
    this.shakeAt = -1e9;

    this.entranceAt = -1e9;
    this.keepAlive = false;
    this.dirty = true;
    this.raf = 0;
    this.lastTs = 0;
    this.frameDt = 16;
    this.onFrame = null;

    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.pad = 0;
    this.gap = 0;
    this.gradIdle = null;
    this.gradSel = null;

    if (document.fonts && document.fonts.load) {
      document.fonts
        .load(`700 40px ${LETTER_FONT}`)
        .then(() => this.invalidate())
        .catch(() => {});
    }
  }

  /* ---------------------------------------------------------------- */
  /* sizing                                                            */
  /* ---------------------------------------------------------------- */

  mount(stage) {
    this.stage = stage;
    const resize = () => this.layout();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('orientationchange', resize, { passive: true });
    this.layout();
  }

  layout() {
    if (!this.stage) return;
    const rect = this.stage.getBoundingClientRect();
    const side = Math.max(160, Math.floor(Math.min(rect.width, rect.height)));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (side === this.w && dpr === this.dpr) {
      this.invalidate();
      return;
    }
    this.w = side;
    this.h = side;
    this.dpr = dpr;
    this.canvas.style.width = `${side}px`;
    this.canvas.style.height = `${side}px`;
    this.canvas.width = Math.round(side * dpr);
    this.canvas.height = Math.round(side * dpr);
    this.pad = Math.round(side * 0.022);
    this.gap = Math.round(side * 0.016);
    this.gradIdle = null;
    this.gradSel = null;
    this.invalidate();
  }

  get size() {
    return this.board ? this.board.size : 4;
  }

  cellSize() {
    const n = this.size;
    return (this.w - this.pad * 2 - this.gap * (n - 1)) / n;
  }

  cellRect(i) {
    const n = this.size;
    const c = this.cellSize();
    const col = i % n;
    const row = Math.floor(i / n);
    return { x: this.pad + col * (c + this.gap), y: this.pad + row * (c + this.gap), s: c };
  }

  center(i) {
    const r = this.cellRect(i);
    return { x: r.x + r.s / 2, y: r.y + r.s / 2 };
  }

  /** CSS-pixel point → cell index, or -1. */
  hitTest(x, y) {
    if (!this.board) return -1;
    const n = this.board.size;
    const c = this.cellSize();
    const step = c + this.gap;
    const col = Math.floor((x - this.pad) / step);
    const row = Math.floor((y - this.pad) / step);
    if (col < 0 || row < 0 || col >= n || row >= n) return -1;
    const inX = x - this.pad - col * step;
    const inY = y - this.pad - row * step;
    if (inX > c + this.gap * 0.5 || inY > c + this.gap * 0.5) return -1;
    return row * n + col;
  }

  /* ---------------------------------------------------------------- */
  /* public API                                                        */
  /* ---------------------------------------------------------------- */

  setBoard(board) {
    this.board = board;
    this.path = [];
    this.pointer = null;
    this.dragging = false;
    this.particles.length = 0;
    this.floats.length = 0;
    this.pops.clear();
    this.hint = null;
    this.entranceAt = performance.now();
    this.invalidate();
  }

  setPath(path, { dragging = false } = {}) {
    this.path = path;
    this.dragging = dragging;
    this.invalidate();
  }

  setPointer(pos) {
    this.pointer = pos;
    this.invalidate();
  }

  pop(i) {
    this.pops.set(i, performance.now());
    this.invalidate();
  }

  burst(i, count = 10) {
    if (this.reduceMotion) return;
    const { x, y } = this.center(i);
    const palette = COLORS.spark;
    for (let k = 0; k < count; k++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 240;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 70,
        age: 0,
        max: 520 + Math.random() * 380,
        size: 2 + Math.random() * 3.4,
        color: palette[(Math.random() * palette.length) | 0],
        spin: Math.random() * 6,
      });
    }
    this.invalidate();
  }

  confetti() {
    if (this.reduceMotion) return;
    const { w, h } = this;
    const palette = COLORS.spark;
    for (let k = 0; k < 90; k++) {
      this.particles.push({
        x: w * 0.5 + (Math.random() - 0.5) * w * 0.6,
        y: h * 0.5 + (Math.random() - 0.5) * h * 0.2,
        vx: (Math.random() - 0.5) * 620,
        vy: -120 - Math.random() * 520,
        age: 0,
        max: 900 + Math.random() * 700,
        size: 2.5 + Math.random() * 4,
        color: palette[(Math.random() * palette.length) | 0],
        spin: Math.random() * 6,
      });
    }
    this.invalidate();
  }

  float(i, text) {
    const { x, y } = this.center(i);
    // start just above the tile so the number never sits on the letter
    this.floats.push({ x, y: y - this.cellSize() * 0.62, text, age: 0, max: TIMING.floatMs });
    this.invalidate();
  }

  shake() {
    if (this.reduceMotion) return;
    this.shakeAt = performance.now();
    this.invalidate();
  }

  showHint(path) {
    this.hint = { set: new Set(path), until: performance.now() + 2800 };
    this.invalidate();
  }

  invalidate() {
    this.dirty = true;
    if (!this.raf) {
      this.lastTs = 0;
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  /* ---------------------------------------------------------------- */
  /* loop                                                              */
  /* ---------------------------------------------------------------- */

  loop = (ts) => {
    this.raf = 0;
    const dt = this.lastTs ? Math.min(64, ts - this.lastTs) : 16;
    this.lastTs = ts;
    this.frameDt = dt;

    if (this.onFrame) this.onFrame(dt, ts);

    const busy = this.busy(ts);
    if (busy || this.dirty) {
      this.draw(ts);
      this.dirty = false;
    }
    if (busy || this.dirty) {
      this.raf = requestAnimationFrame(this.loop);
    } else {
      this.lastTs = 0;
    }
  };

  busy(ts) {
    const entranceSpan = TIMING.tileEntrance + this.size * 2 * TIMING.tileStagger + 80;
    return (
      this.keepAlive ||
      ts - this.entranceAt < entranceSpan ||
      this.particles.length > 0 ||
      this.floats.length > 0 ||
      this.pops.size > 0 ||
      (this.hint !== null && ts < this.hint.until) ||
      ts - this.shakeAt < TIMING.shakeMs ||
      this.dragging
    );
  }

  /* ---------------------------------------------------------------- */
  /* drawing                                                           */
  /* ---------------------------------------------------------------- */

  draw(ts) {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.board) return;

    ctx.save();
    const shakeAge = ts - this.shakeAt;
    if (shakeAge >= 0 && shakeAge < TIMING.shakeMs) {
      const k = 1 - shakeAge / TIMING.shakeMs;
      ctx.translate(Math.sin(shakeAge / 13) * 7 * k, 0);
    }

    this.drawPanel();
    this.drawRibbon();
    this.drawTiles(ts);
    this.drawFloats(ts);
    this.drawParticles(ts);
    ctx.restore();
  }

  drawPanel() {
    const { ctx, w } = this;
    roundRect(ctx, 0.5, 0.5, w - 1, w - 1, w * 0.045);
    ctx.fillStyle = COLORS.boardBg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.boardEdge;
    ctx.stroke();
  }

  drawRibbon() {
    if (!this.path.length) return;
    const { ctx } = this;
    const c = this.cellSize();
    const pts = this.path.map((i) => this.center(i));
    if (this.dragging && this.pointer) pts.push(this.pointer);
    if (pts.length < 2) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);

    ctx.lineWidth = c * 0.26;
    ctx.strokeStyle = COLORS.pathGlow;
    ctx.shadowColor = 'rgba(233, 185, 73, 0.85)';
    ctx.shadowBlur = c * 0.3;
    ctx.stroke();

    ctx.lineWidth = c * 0.07;
    ctx.strokeStyle = 'rgba(255, 247, 226, 0.95)';
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
  }

  tileGradient(selected) {
    const key = selected ? 'gradSel' : 'gradIdle';
    if (this[key]) return this[key];
    const c = this.cellSize();
    const g = this.ctx.createLinearGradient(0, -c / 2, 0, c / 2);
    if (selected) {
      g.addColorStop(0, COLORS.selectedTop);
      g.addColorStop(1, COLORS.selectedBottom);
    } else {
      g.addColorStop(0, COLORS.tileTop);
      g.addColorStop(1, COLORS.tileBottom);
    }
    this[key] = g;
    return g;
  }

  drawTiles(ts) {
    const { ctx } = this;
    const n = this.size;
    const selected = new Set(this.path);
    const hintSet = this.hint && ts < this.hint.until ? this.hint.set : null;

    for (let i = 0; i < n * n; i++) {
      const { x, y, s } = this.cellRect(i);
      const ch = this.board.cells[i];
      const isSel = selected.has(i);

      const delay = (Math.floor(i / n) + (i % n)) * TIMING.tileStagger;
      const t = clamp((ts - this.entranceAt - delay) / TIMING.tileEntrance, 0, 1);
      if (t <= 0) continue;
      let scale = easeOutBack(t);
      const alpha = clamp(t * 2, 0, 1);

      const popAt = this.pops.get(i);
      if (popAt !== undefined) {
        const p = (ts - popAt) / TIMING.popMs;
        if (p >= 1) this.pops.delete(i);
        else scale *= 1 + 0.16 * Math.sin(Math.PI * p) * (1 - p);
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x + s / 2, y + s / 2);
      ctx.scale(scale, scale);

      roundRect(ctx, -s / 2, -s / 2, s, s, s * 0.18);
      ctx.fillStyle = this.tileGradient(isSel);
      if (isSel) {
        ctx.shadowColor = 'rgba(233, 185, 73, 0.5)';
        ctx.shadowBlur = s * 0.34;
      } else {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = s * 0.14;
        ctx.shadowOffsetY = s * 0.04;
      }
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.lineWidth = 1;
      ctx.strokeStyle = isSel ? 'rgba(255, 255, 255, 0.4)' : COLORS.tileEdge;
      ctx.stroke();

      if (hintSet && hintSet.has(i) && !isSel) {
        const pulse = 0.3 + 0.35 * Math.sin(ts / 180);
        ctx.lineWidth = 2;
        ctx.strokeStyle = `rgba(95, 224, 192, ${pulse.toFixed(3)})`;
        roundRect(ctx, -s / 2 + 1, -s / 2 + 1, s - 2, s - 2, s * 0.18);
        ctx.stroke();
      }

      ctx.font = `700 ${s * 0.58}px ${LETTER_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const m = ctx.measureText(ch);
      const asc = m.actualBoundingBoxAscent || s * 0.34;
      const desc = m.actualBoundingBoxDescent || s * 0.08;
      ctx.fillStyle = isSel ? COLORS.selectedText : COLORS.tileText;
      ctx.fillText(ch, 0, (asc - desc) / 2);

      ctx.restore();
    }
  }

  drawFloats(ts) {
    const { ctx } = this;
    const dt = this.frameDt;
    for (let k = this.floats.length - 1; k >= 0; k--) {
      const f = this.floats[k];
      f.age += dt;
      const p = f.age / f.max;
      if (p >= 1) {
        this.floats.splice(k, 1);
        continue;
      }
      const size = Math.round(this.cellSize() * 0.42);
      const y = Math.max(size * 0.8, f.y - easeOutCubic(p) * this.cellSize() * 0.85);
      ctx.save();
      // hold full brightness for the first third, then fade out
      ctx.globalAlpha = Math.max(0, Math.min(1, (1 - p) * 1.8));
      ctx.font = `900 ${size}px Cairo, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, size * 0.16);
      ctx.strokeStyle = 'rgba(6, 9, 13, 0.9)';
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = COLORS.selectedTop;
      ctx.fillText(f.text, f.x, y);
      ctx.restore();
    }
  }

  drawParticles() {
    const { ctx } = this;
    const dt = this.frameDt / 1000;
    for (let k = this.particles.length - 1; k >= 0; k--) {
      const p = this.particles[k];
      p.age += this.frameDt;
      if (p.age >= p.max) {
        this.particles.splice(k, 1);
        continue;
      }
      p.vy += 900 * dt;
      p.vx *= 0.985;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.spin += 0.12;
      const life = 1 - p.age / p.max;
      ctx.save();
      ctx.globalAlpha = Math.max(0, life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spin);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }
}
