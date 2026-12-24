# وَصْل · Wasl

**An Arabic word-connection game for the browser.** Drag across neighbouring letters to spell a
word; the letters physically join as your finger moves, the way Arabic is written. Clear every
hidden word before the clock runs out and the next level opens.

No frameworks. No dependencies. No build step needed to play.

[![Start screen](docs/01-start.png)](dist/wasl.html)

<p align="center">
  <img src="docs/03-tracing.png" width="32%" alt="Dragging across letters, the path glowing between tiles">
  <img src="docs/04-word-found.png" width="32%" alt="A found word, its points floating above the board">
  <img src="docs/05-level-complete.png" width="32%" alt="Level complete screen with score breakdown">
</p>

> **اللعبة بالعربية.** صِل الحروف المتجاورة لتكوين كلمات، واجمع النقاط قبل انتهاء الوقت.
> الواجهة من اليمين إلى اليسار، ومصمَّمة للهاتف أولًا، وتعطي الأولوية للخط العربي.

---

## Why this game

Arabic letters change shape and *join* depending on their neighbours — ك + ت + ا + ب becomes
**كتاب**. That property is the whole game: as you drag, the letters you picked are rendered as one
running string, so the word forms under your finger instead of appearing at the end. It is a
mechanic Latin-script word games cannot have, and it happens to suit a phone perfectly: one thumb,
one gesture, no typing, no keyboard.

The design goals were:

- **One gesture.** No menus between you and the board. Drag, or tap tiles one by one.
- **Readable at arm's length.** Large Arabic glyphs on generous tiles, high contrast, no clutter.
- **Honest RTL.** The layout is `dir="rtl"` all the way down, not mirrored CSS on an LTR page.
- **Always solvable.** Every level is generated so that the words it asks for are physically on
  the board. A hint can point at the exact path.

## How to play

| | |
|---|---|
| **Select** | Drag across adjacent tiles (horizontal, vertical or diagonal). Or tap a tile, then tap its neighbours. |
| **Submit** | Lift your finger. A single tapped tile stays selected so you can build the word tap by tap. |
| **Letters** | Each tile can be used once per word. |
| **Goal** | Find every hidden word before the timer empties. |
| **Extras** | Any other valid Arabic word on the board scores too, at a reduced rate. |
| **Help** | Three hints per level (each lights up a path for a moment), plus a shuffle that re-deals the unused letters. |

**Scoring.** Base points by length (3→30, 4→65, 5→110, 6→170), multiplied by a combo that grows
while you keep finding words within nine seconds of each other (up to ×4). Finishing a level adds
3 points per second left on the clock. Bonus words pay 60% of their base value.

**Progression.** Level 1 opens on a 4×4 board with three words; boards grow to 6×6, word counts rise
to seven and the clock tightens, then the curve plateaus into an endless run. The best score, the
best level reached and lifetime word count are stored on the device.

## Run it

Three ways, in order of least effort:

```bash
# 1. no tools at all — open the single-file build
open dist/wasl.html          # or just double-click it

# 2. develop against the real modules (ES modules need a server)
npm start                    # → http://localhost:5173
npm test                     # 15 assertions, no test framework
npm run build                # rebuild dist/wasl.html
npm run shots                # headless play-through + screenshots into docs/
```

Node is only needed for the dev server, the tests and the build. The game itself is plain
HTML/CSS/JS and runs in any current browser.

## How it works

### The game loop

There is exactly **one** animation frame loop in the project, in `js/render.js`. Everything else is
event-driven, so there is no second timer fighting it for the frame.

```
requestAnimationFrame(loop)
        │
        ├─ dt = min(now - last, 64ms)        clamp: a backgrounded tab must not skip a level
        │
        ├─ onFrame(dt)                        main.js hook:
        │     └─ game.update(dt)              timer down, combo expiry, 'tick' + 'over' events
        │     └─ ui.setTime(...)              HUD writes only when the value actually changes
        │
        ├─ busy() ?                           is anything still moving?
        │     yes → draw(now); request another frame
        │     no  → draw once if dirty, then stop requesting frames
        │
        └─ input event → invalidate() → wakes the loop again
```

`busy()` is the reason the loop sleeps. It is true while a level is being played, while tiles are
still flying in, while particles or score floats are alive, while a hint is pulsing, or while a
finger is down. On the menu, or between levels, the loop parks itself and the page costs nothing.

Every animation stores *when it started* and is drawn as a pure function of `now` (`easeOutBack(t)`,
`easeOutCubic(t)`, `sin(π·t)`), so a slow frame stretches an animation instead of skipping part of
it, and nothing drifts out of sync with the timer.

The rules live in `js/game.js` as a small state machine:

```
menu ──start──▶ playing ──all goals found──▶ level ──next──▶ playing (level + 1)
                   │
                   └──timer hits 0──▶ over ──retry──▶ playing (level 1)
```

`Game` never touches the DOM or the canvas. It emits events (`word`, `level:complete`, `over`,
`hint`, `tick`, `combo`) and `main.js` decides what that means for the screen, the sound and the
saved profile. That is why the rules fit on one screen and can be tested without a browser.

### Level generation

`js/board.js`, ~150 lines, no randomness outside a seeded PRNG (`mulberry32`) so a seed always
rebuilds the same board.

1. **Pick candidates.** Shuffle the dictionary, interleaving long and short words so a board is
   never all three-letter words.
2. **Place each goal word** as a random walk across adjacent cells. A cell that already holds the
   same letter may be reused, so words cross like a crossword; a different letter is never
   overwritten. Each word gets up to 60 attempts. **The resulting path is stored.**
3. **Fill the empty cells** by sampling letters from the dictionary's own letter frequency, so the
   board looks like Arabic rather than uniform noise.
4. **Search the finished grid** for every dictionary word it contains — depth-first with a prefix
   set, so a path dies the moment it stops spelling a prefix of something real. This is what makes
   bonus words and the "already found" check exact.

Storing the path in step 2 is what makes the rest cheap: a hint is a stored array, "is the level
finished" is a flag per goal, and the completion check can never disagree with the board.

Because every goal word is *placed*, a level cannot be unsolvable. The tests prove it for 14 levels
× 40 seeds by re-deriving each word from the grid instead of trusting the generator.

### Arabic text

`js/arabic.js` is deliberately small and does two jobs.

**Matching is forgiving.** Words are compared in a normalized form: `أ إ آ ٱ → ا`, `ى → ي`,
`ة → ه`, `ئ → ي`, `ؤ → و`, and all diacritics and tatweel are stripped. A player who picks ه for ة
is right, because they are. Letters containing a hamza seat (ئ، ؤ) are kept out of the dictionary on
purpose — they would put a two-part glyph on a single tile.

**Display is not normalized.** The tiles and the running word show the real spelling, so the browser
shapes the letters contextually and they visibly connect as you drag. The tiles also hold their
canonical form (`ة`, `أ`, `ى`) rather than the folded one, so the board never looks misspelled.

### Rendering

The board is one `<canvas>`; everything made of text is real DOM. That split is intentional: the
canvas gives cheap particles, glows and 60fps tile motion, while the browser keeps ownership of
Arabic shaping, font fallback, text selection and screen readers for the HUD.

- Device pixel ratio is honoured (capped at 3) and the canvas is sized by a `ResizeObserver` on its
  container, so rotation and desktop resizing are handled by measurement, not media queries.
- Tile gradients are created once per size and cached; the per-frame work is transforms and fills.
- Glyphs are optically centred using `measureText().actualBoundingBoxAscent/Descent`, so letters of
  different heights sit properly in their tiles.
- Particles are capped and drawn as rotated squares — no images, no sprite sheets.
- `prefers-reduced-motion` and the in-game "reduce motion" switch both disable particles, confetti
  and shake, and the CSS animation set is flattened.

### Sound

`js/audio.js` synthesises every sound with the Web Audio API: two oscillators and a gain envelope
per cue. No audio files, nothing to download, and the context is only created on the first gesture
because browsers block autoplay.

### Storage

`js/storage.js` is the only module that touches `localStorage`, under the key `wasl.save.v1`:

```json
{ "version": 1, "best": 0, "bestLevel": 1, "totalWords": 0, "runs": 0,
  "settings": { "sound": true, "haptics": true, "motion": false } }
```

Every access is wrapped: in private mode, in an embedded frame, or with cookies off, `localStorage`
throws and the game keeps playing with an in-memory profile for that session instead of breaking.

## Project structure

```
wasl/
├── index.html              the shell: HUD, screens, buttons, canvas — no inline logic
├── css/
│   ├── base.css            design tokens, reset, page shell, reduced motion
│   └── ui.css              components: HUD, timer, word trail, slots, buttons, screens
├── js/
│   ├── main.js             wiring: builds the objects, connects events, owns the boot
│   ├── game.js             rules, scoring, level lifecycle, the state machine
│   ├── board.js            generation, word search, adjacency, hints, shuffle
│   ├── words.js            the dictionary (481 common words, 3–6 letters)
│   ├── arabic.js           normalization, joining, digit helpers
│   ├── render.js           canvas renderer, the animation loop, particles
│   ├── input.js            pointer → letter path (drag and tap-to-build)
│   ├── ui.js               DOM layer: HUD, slots, screens, toast
│   ├── audio.js            Web Audio sound synthesis
│   ├── storage.js          the only localStorage access, with a safe fallback
│   ├── config.js           every tunable number: levels, scoring, colours, timings
│   └── rng.js              seeded PRNG so boards are reproducible
├── tests/smoke.mjs         dictionary, geometry, generation, scoring, performance
├── tools/
│   ├── serve.mjs           dependency-free static server for development
│   ├── build.mjs           inlines modules + CSS into one portable HTML file
│   └── shoot.mjs           headless Chrome play-through that captures the screenshots
├── docs/                   screenshots used above
└── dist/wasl.html          the single-file build (committed on purpose)
```

`dist/wasl.html` is committed so a clone can be played by double-clicking one file. It is generated —
edit the sources, then `npm run build`.

## Testing

`npm test` runs `tests/smoke.mjs`: 15 assertions with `node:assert`, no framework, about 300ms.

- every dictionary word is 3–6 Arabic letters, unique after normalization, and normalization is
  idempotent and length-preserving;
- hamza, ta-marbuta and alef-maqsura fold as documented;
- neighbour counts and adjacency are correct at corners, edges and the middle;
- **every level 1–14 is solvable for 40 seeds**: the goal count is right, each stored path is
  connected with no repeated cell, the letters on the board really spell the word, and the word
  search agrees it exists;
- generation is deterministic for a seed and varied across seeds;
- a shuffle preserves the letter multiset and keeps every goal solvable;
- a full 6×6 word search stays under 16ms, i.e. inside one frame.

`tools/shoot.mjs` is the browser-side check: it drives Chrome over the DevTools protocol, plays a
real level by dragging actual goal paths, captures each screen, and fails the run if the page logged
any error. It is also how the screenshots in `docs/` are produced, so they cannot drift from the
code.

## Design decisions

**Why no framework.** The whole game is one screen with a canvas and a dozen DOM nodes. A framework
would add a build pipeline, a dependency tree and a hydration step to something that renders in 90 kB
and starts in a few milliseconds. Plain modules also keep the interesting part — the loop and the
generator — visible.

**Why canvas *and* DOM.** Canvas for the board, because tile motion, glows and particles are exactly
what it is good at. DOM for the words, because Arabic shaping and text rendering are things browsers
have spent decades getting right and I do not want to re-implement them in `fillText`.

**Why a hand-rolled bundler.** `tools/build.mjs` is 60 lines that turn the ES modules into one file
with a tiny module registry, so the game can be opened from a USB stick or pasted into any static
host. It is not a general-purpose bundler and does not pretend to be — it handles exactly the syntax
this project uses and fails loudly on anything else.

**What I would do next.** A daily seeded challenge with a shareable result; a service worker so it
installs and plays offline; a bigger dictionary with a difficulty tier per word; animating the
letters *into* their joined shapes on submit; and an optional "learn the word" card for learners of
Arabic.

## Deploy

The repository is a static site, so any static host works with no configuration.

```bash
# GitHub Pages
git remote add origin https://github.com/<you>/wasl.git
git push -u origin main
# then: Settings → Pages → Deploy from branch → main / (root)
```

The game is served from the repository root (`index.html` at the top level). If you would rather
publish a single file, upload `dist/wasl.html` anywhere that serves HTML — it has no other
requests except the optional Google Fonts link, and falls back to system Arabic fonts without it.

## Credits

- Design and code: **Yousef Ahmed**.
- Typefaces: [Amiri](https://fonts.google.com/specimen/Amiri) and
  [Cairo](https://fonts.google.com/specimen/Cairo), both under the SIL Open Font License, loaded from
  Google Fonts with a system-Arabic fallback stack.
- Dictionary: hand-curated common Modern Standard Arabic words. No corpus was copied.

## License

MIT — see [LICENSE](LICENSE).
