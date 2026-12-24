/**
 * tools/shoot.mjs — headless screenshots and a real play-through check.
 *
 * Drives Chrome over the DevTools protocol with nothing but Node built-ins:
 * it opens the game at phone size, plays a real word by dragging across the
 * goal path, and captures each screen. Any console error or page error is
 * printed at the end and makes the script exit non-zero, so it doubles as a
 * smoke test of the browser side.
 *
 *   node tools/shoot.mjs http://localhost:8080 docs/
 */

import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const URL_BASE = process.argv[2] || 'http://localhost:8080';
const OUT_DIR = process.argv[3] || 'docs';
const PORT = 9333;
const CHROME = process.env.CHROME_BIN || 'google-chrome';

mkdirSync(OUT_DIR, { recursive: true });
rmSync('/tmp/wasl-chrome', { recursive: true, force: true });

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/tmp/wasl-chrome',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--font-render-hinting=none',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

const cleanup = () => {
  try {
    chrome.kill('SIGKILL');
  } catch (e) {
    /* already gone */
  }
};
process.on('exit', cleanup);

/* ------------------------------------------------------------------ */
/* tiny CDP client                                                     */
/* ------------------------------------------------------------------ */

async function findTarget() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch (e) {
      /* not up yet */
    }
    await sleep(150);
  }
  throw new Error('Chrome did not expose a page target');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.logs = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.logs.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        this.logs.push('exception: ' + (d.exception?.description || d.text));
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.logs.push('log: ' + msg.params.entry.text);
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    return new CDP(ws);
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error('eval failed: ' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
    }
    return res.result.value;
  }

  async shot(name) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const path = `${OUT_DIR}/${name}.png`;
    writeFileSync(path, Buffer.from(data, 'base64'));
    console.log('  wrote', path);
  }
}

/* ------------------------------------------------------------------ */
/* scenes                                                              */
/* ------------------------------------------------------------------ */

async function clickAt(cdp, x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(40);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickSelector(cdp, selector) {
  const box = await cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!box) throw new Error('no element ' + selector);
  await clickAt(cdp, box.x, box.y);
}

/** Drag the finger across the cells of a goal word and release. */
async function dragWord(cdp, goalIndex = 0, holdShot = null) {
  const points = await cdp.eval(`(() => {
    const { game, renderer } = window.__wasl;
    const goal = game.board.goals[${goalIndex}];
    const rect = renderer.canvas.getBoundingClientRect();
    return goal.path.map((i) => {
      const c = renderer.center(i);
      return { x: rect.left + c.x, y: rect.top + c.y };
    });
  })()`);

  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...points[0], button: 'left', clickCount: 1 });
  for (const p of points.slice(1)) {
    await sleep(55);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p, button: 'left' });
  }
  await sleep(80);
  if (holdShot) await cdp.shot(holdShot);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...points[points.length - 1], button: 'left', clickCount: 1 });
  await sleep(220);
}

/* ------------------------------------------------------------------ */

const wsUrl = await findTarget();
const cdp = await CDP.connect(wsUrl);

await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
const VW = Number(process.env.VIEWPORT_W || 390);
const VH = Number(process.env.VIEWPORT_H || 844);
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: VW,
  height: VH,
  deviceScaleFactor: 2,
  mobile: true,
});
await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

const target = URL_BASE.includes('.html') ? `${URL_BASE}?debug` : `${URL_BASE}/?debug`;
console.log('opening', target);
await cdp.send('Page.navigate', { url: target });
await sleep(2200);

// some hosts (code sandboxes) put a trust screen in front of the page
const interstitial = await cdp.eval(`(() => {
  const el = [...document.querySelectorAll('a, button')].find((n) =>
    /proceed|continue to|trust this/i.test(n.textContent || '')
  );
  if (!el) return null;
  el.click();
  return (el.textContent || '').trim();
})()`);
if (interstitial) {
  console.log('dismissed trust screen:', interstitial);
  await sleep(2000);
}

// 1 — start screen
await cdp.shot('01-start');

// 2 — a level in progress, with a word being traced
await clickSelector(cdp, '#playBtn');
await sleep(1200);
await cdp.shot('02-board');
await dragWord(cdp, 0, '03-tracing');
await sleep(300);
await cdp.shot('04-word-found');

const probe = await cdp.eval(`(() => {
  const slots = [...document.querySelectorAll('#slots .slot')].map(
    (s) => (s.classList.contains('is-found') ? 'FOUND:' : '') + s.textContent
  );
  const goals = window.__wasl.game.board.goals.map((g) => g.display + (g.found ? '*' : ''));
  const canvas = document.getElementById('board');
  const stage = document.querySelector('.stage').getBoundingClientRect();
  return {
    slots,
    goals,
    dir: getComputedStyle(document.getElementById('slots')).direction,
    rects: [...document.querySelectorAll('#slots .slot')].map((el) =>
      Math.round(el.getBoundingClientRect().left)
    ),
    order: [...document.querySelectorAll('#slots .slot')].map((el) => el.textContent),
    flex: getComputedStyle(document.getElementById('slots')).flexDirection,
    canvas: [canvas.style.width, canvas.style.height],
    stage: [Math.round(stage.width), Math.round(stage.height)],
  };
})()`);
console.log('probe:', JSON.stringify(probe));

// 3 — solve the level for real, then the completion screen
const remaining = await cdp.eval('window.__wasl.game.board.goals.length');
for (let i = 1; i < remaining; i++) {
  await dragWord(cdp, i);
  await sleep(250);
}
await sleep(900);
await cdp.shot('05-level-complete');

// 4 — next level, then run the clock out for the game-over screen
await clickSelector(cdp, '#nextBtn');
await sleep(900);
await cdp.eval('window.__wasl.game.timeLeft = 800;');
await sleep(1400);
await cdp.shot('06-game-over');

// 5 — settings sheet
await clickSelector(cdp, '#homeBtn');
await sleep(700);
await clickSelector(cdp, '#playBtn');
await sleep(600);
await clickSelector(cdp, '#menuBtn');
await sleep(600);
await cdp.shot('07-settings');

const state = await cdp.eval(`(() => {
  const s = JSON.parse(localStorage.getItem('wasl.save.v1') || '{}');
  return { save: s, phase: window.__wasl.game.phase };
})()`);

console.log('\nstate after play-through:', JSON.stringify(state));
if (cdp.logs.length) {
  console.log('\nPAGE ERRORS:');
  for (const l of cdp.logs) console.log(' -', l);
  process.exitCode = 1;
} else {
  console.log('\nno console errors');
}
cleanup();
