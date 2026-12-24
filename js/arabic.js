/**
 * arabic.js — Arabic text handling.
 *
 * Two things matter for the game:
 *  1. Letters are matched in a *normalized* form, so a player who picks "ه"
 *     is credited for "ة", and "ا" covers "أ إ آ". Arabic word games must be
 *     forgiving about hamza and ta-marbuta or they feel broken.
 *  2. The chosen letters are joined into one string for display, so the
 *     browser shapes them contextually (ك + ت + ا + ب → كتاب). That is the
 *     whole visual hook of the game: the letters physically connect.
 */

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

const FOLD = {
  '\u0623': '\u0627', // أ
  '\u0625': '\u0627', // إ
  '\u0622': '\u0627', // آ
  '\u0671': '\u0627', // ٱ
  '\u0649': '\u064A', // ى
  '\u0626': '\u064A', // ئ
  '\u0624': '\u0648', // ؤ
  '\u0629': '\u0647', // ة
};

/** Collapse a word to its comparable key. */
export function normalize(text) {
  let out = '';
  const s = text.replace(DIACRITICS, '');
  for (const ch of s) {
    if (ch === ' ') continue;
    out += FOLD[ch] || ch;
  }
  return out;
}

/** Join selected letters the way a reader would see them. */
export function joinLetters(letters) {
  return letters.join('');
}

/** Arabic-Indic digits. */
export function toArabicDigits(n) {
  return String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
}

const ARABIC_RANGE = /[\u0621-\u064A]/;

export function isArabicLetter(ch) {
  return ARABIC_RANGE.test(ch);
}

/**
 * Letters that never connect to the following letter. Used by the README
 * explanation of why a joined run sometimes looks like separate shapes.
 */
export const NON_CONNECTING = new Set(['ا', 'د', 'ذ', 'ر', 'ز', 'و', 'ء']);
