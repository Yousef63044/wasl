/**
 * config.js — every tunable number in one place.
 * Keeping tuning out of the systems makes it possible to re-balance the game
 * without touching game logic.
 */

export const LEVELS = [
  { size: 4, goals: 3, seconds: 110 },
  { size: 4, goals: 4, seconds: 105 },
  { size: 5, goals: 4, seconds: 115 },
  { size: 5, goals: 5, seconds: 110 },
  { size: 5, goals: 5, seconds: 100 },
  { size: 6, goals: 5, seconds: 115 },
];

/** Difficulty curve for level `n` (1-based). Endless after the hand-tuned table. */
export function levelConfig(n) {
  if (n <= LEVELS.length) {
    const base = LEVELS[n - 1];
    return { index: n, size: base.size, goals: base.goals, seconds: base.seconds };
  }
  const extra = n - LEVELS.length;
  return {
    index: n,
    size: 6,
    goals: Math.min(7, 5 + Math.floor(extra / 2)),
    seconds: Math.max(65, 110 - extra * 4),
  };
}

export const RULES = {
  minWordLength: 3,
  maxWordLength: 6,
  hintsPerLevel: 3,
  /** points by word length; index = length */
  pointsByLength: { 3: 30, 4: 65, 5: 110, 6: 170, 7: 240 },
  bonusWordFactor: 0.6,
  /** a find inside this window keeps the combo alive */
  comboWindowMs: 9000,
  maxCombo: 4,
  timeBonusPerSecond: 3,
  /** seconds left at which the timer starts pulsing */
  criticalSeconds: 12,
};

export const COLORS = {
  boardBg: 'rgba(255, 255, 255, 0.022)',
  boardEdge: 'rgba(255, 255, 255, 0.07)',
  tileTop: '#212C39',
  tileBottom: '#161F29',
  tileEdge: 'rgba(255, 255, 255, 0.09)',
  tileText: '#E8E2D6',
  selectedTop: '#F7E3A1',
  selectedBottom: '#E9B949',
  selectedText: '#1B1204',
  hint: '#5FE0C0',
  danger: '#E2574C',
  pathGlow: 'rgba(233, 185, 73, 0.55)',
  spark: ['#F7E3A1', '#E9B949', '#5FE0C0', '#FFF7E2'],
};

/** ms */
export const TIMING = {
  tileEntrance: 420,
  tileStagger: 22,
  popMs: 260,
  floatMs: 900,
  shakeMs: 260,
};
