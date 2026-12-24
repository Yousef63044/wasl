/**
 * storage.js — the only module that touches localStorage.
 *
 * The game must never crash because storage is unavailable (private mode,
 * embedded frames, disabled cookies), so every access is guarded and the
 * module degrades to an in-memory object for the session.
 */

const KEY = 'wasl.save.v1';

const DEFAULTS = {
  version: 1,
  best: 0,
  bestLevel: 1,
  totalWords: 0,
  runs: 0,
  settings: { sound: true, haptics: true, motion: false },
};

let memory = null;
let available = true;

function readRaw() {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    available = false;
    return null;
  }
}

function merge(base, patch) {
  return {
    ...base,
    ...patch,
    settings: { ...base.settings, ...(patch && patch.settings ? patch.settings : {}) },
  };
}

export function load() {
  if (!available) return memory || (memory = merge(DEFAULTS, {}));
  const raw = readRaw();
  memory = merge(DEFAULTS, raw || {});
  return memory;
}

export function save(patch) {
  const next = merge(load(), patch || {});
  memory = next;
  if (available) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch (err) {
      available = false;
    }
  }
  return next;
}

export function reset() {
  memory = merge(DEFAULTS, {});
  if (available) {
    try {
      window.localStorage.removeItem(KEY);
    } catch (err) {
      available = false;
    }
  }
  return memory;
}

export function isAvailable() {
  return available;
}
