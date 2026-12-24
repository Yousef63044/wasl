/**
 * audio.js — sound with no audio files.
 *
 * Everything is synthesised with the Web Audio API: a couple of oscillators
 * and a gain envelope. The context is created on the first user gesture
 * because browsers block autoplay.
 */

export class AudioKit {
  constructor(enabled = true) {
    this.enabled = enabled;
    this.ctx = null;
    this.master = null;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.22 : 0;
  }

  /** Must be called from a user gesture (pointerdown / click). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.22 : 0;
    this.master.connect(this.ctx.destination);
  }

  tone({ freq, dur = 0.12, type = 'sine', gain = 0.5, delay = 0, glide = 0 }) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + glide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  pick(i = 0) {
    this.tone({ freq: 330 + Math.min(i, 8) * 26, dur: 0.07, type: 'triangle', gain: 0.28 });
  }

  good(len) {
    const base = 392 + Math.min(len, 6) * 12;
    this.tone({ freq: base, dur: 0.16, type: 'sine', gain: 0.4 });
    this.tone({ freq: base * 1.5, dur: 0.22, type: 'sine', gain: 0.24, delay: 0.06 });
  }

  bonus() {
    this.tone({ freq: 660, dur: 0.1, type: 'triangle', gain: 0.3 });
    this.tone({ freq: 990, dur: 0.16, type: 'triangle', gain: 0.2, delay: 0.07 });
  }

  bad() {
    this.tone({ freq: 190, dur: 0.18, type: 'sawtooth', gain: 0.16, glide: -60 });
  }

  level() {
    [523, 659, 784, 1046].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.3, type: 'sine', gain: 0.26, delay: i * 0.09 })
    );
  }

  over() {
    [392, 330, 262].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.4, type: 'sine', gain: 0.26, delay: i * 0.13 })
    );
  }

  tick() {
    this.tone({ freq: 880, dur: 0.05, type: 'square', gain: 0.1 });
  }
}
