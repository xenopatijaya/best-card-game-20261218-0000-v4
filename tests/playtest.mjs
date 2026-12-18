// SPDX-License-Identifier: MIT
// MOONLEDGER headless playtest + screenshot staging via Chrome DevTools
// Protocol (no dependencies; Node 22+ global WebSocket/fetch).
//   node tests/playtest.mjs           full playtest, console errors counted
//   node tests/playtest.mjs --shots   also write screenshots/*.jpg 1280x720
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME
  ?? join(homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');
const PORT = 8931, DBG = 9333;
const root = new URL('..', import.meta.url).pathname;

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: root, stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', `--remote-debugging-port=${DBG}`, '--remote-debugging-address=127.0.0.1',
  '--window-size=1280,720', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws, msgId = 0;
const pending = new Map();
const consoleErrors = [];
function send(method, params = {}) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result?.result?.value;
}
async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(900);
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 84 });
  mkdirSync(join(root, 'screenshots'), { recursive: true });
  const buf = Buffer.from(r.result.data, 'base64');
  writeFileSync(join(root, 'screenshots', name), buf);
  console.log(`shot ${name}: ${buf.length} bytes`);
  return buf.length;
}

try {
  let targets = null;
  for (let i = 0; i < 40 && !targets; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json(); }
    catch { await sleep(400); }
  }
  if (!targets) throw new Error('chrome devtools never came up');
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown')
      consoleErrors.push(m.params.exceptionDetails?.exception?.description ?? 'exception');
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')
      consoleErrors.push(m.params.entry.text);
  });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const base = `http://127.0.0.1:${PORT}/`;
  let checks = 0;
  const check = (name, cond) => { checks++; console.log(`${cond ? 'ok' : 'FAIL'} ${checks} - ${name}`); if (!cond) process.exitCode = 1; };

  await navigate(base + '?fast=1');
  check('cover title visible', await evaluate(`document.querySelector('.title').textContent.includes('MOON')`));
  check('v4 cover: 3 giant hero cards + raise/streak banner, de-cluttered', await evaluate(
    `document.querySelectorAll('#cover-fan .card.hero').length === 3 &&
     document.querySelector('.raise-banner').textContent.includes('RAISE') &&
     document.querySelector('.raise-banner').textContent.includes('STREAK') &&
     !document.querySelector('.sub') && !document.querySelector('.flow-chips') &&
     !document.querySelector('.cover-stats') && !document.querySelector('.cover-foot') &&
     document.getElementById('scope-strip').textContent.includes('STREAKS')`));
  check('5 rival cards on cover', await evaluate(`document.querySelectorAll('.rival-card').length`) === 5);
  check('howto opens', await evaluate(`document.getElementById('btn-howto').click(), !document.getElementById('overlay').classList.contains('hidden')`));
  await evaluate(`document.getElementById('overlay-close').click()`);
  check('codex opens with mini cards', await evaluate(
    `document.getElementById('btn-codex').click(), document.querySelectorAll('#overlay-body .card').length`) >= 5);
  await evaluate(`document.getElementById('overlay-close').click()`);

  // Start a campaign match vs Mira and play it to completion by clicking
  // the bid the estimate suggests and the first legal glowing card.
  await evaluate(`document.getElementById('btn-campaign').click()`);
  await sleep(400);
  check('table visible with both hands', await evaluate(
    `document.querySelectorAll('#hand-you .card').length === 7 && document.querySelectorAll('#hand-rival .card').length === 7`));
  check('v4 speech + trail + ledger + trump preview, streak chip hidden at 0', await evaluate(
    `document.getElementById('rival-speech').textContent.length > 3 &&
     document.querySelectorAll('#trick-trail .trail-lamp').length === 7 &&
     document.getElementById('moon-ledger').textContent.includes('LEDGER') &&
     document.getElementById('trump-banner').textContent.includes('next') &&
     document.getElementById('you-streak').classList.contains('hidden') &&
     document.getElementById('rival-streak').classList.contains('hidden')`));
  let steps = 0, sawBid = false, sawRaise = false, sawRoundEnd = false;
  while (steps++ < 220) {
    const phase = await evaluate(`(() => {
      const s = window.__moonledger.state;
      if (!s) return 'none';
      if (!document.getElementById('screen-end').classList.contains('hidden')) return 'end';
      if (!document.getElementById('overlay').classList.contains('hidden')) return 'overlay';
      return s.phase + ':' + s.turn;
    })()`);
    if (phase === 'end') break;
    if (phase === 'overlay') {
      sawRoundEnd = true;
      await evaluate(`document.getElementById('ov-next')?.click()`);
      await sleep(350);
    } else if (phase.startsWith('bid')) {
      sawBid = true;
      await evaluate(`document.querySelectorAll('.bid-btn')[3].click()`);
      await sleep(300);
    } else if (phase.startsWith('raise')) {
      // v3: the giant Raise the Moon panel must be up; raise round 1,
      // keep afterwards, so both paths run in one match.
      sawRaise = await evaluate(`!document.getElementById('raise-panel').classList.contains('hidden') &&
        document.querySelector('.raise-title').textContent.includes('RAISE THE MOON')`);
      await evaluate(`document.getElementById(window.__moonledger.state.round === 1 ? 'btn-raise' : 'btn-keep').click()`);
      await sleep(300);
    } else if (phase === 'play:0') {
      const played = await evaluate(`(() => { const c = document.querySelector('#hand-you .card.legal'); if (c) { c.click(); return true; } return false; })()`);
      if (!played) await sleep(400); else await sleep(220);
    } else await sleep(220);
  }
  check('bid phase reached', sawBid);
  check('v3 raise panel reached (RAISE THE MOON)', sawRaise);
  check('round-end panel reached', sawRoundEnd);
  check('match reached end screen', await evaluate(
    `!document.getElementById('screen-end').classList.contains('hidden')`));
  check('end score shown', /-?\d+ — -?\d+/.test(await evaluate(`document.getElementById('end-score').textContent`)));
  await evaluate(`document.getElementById('btn-rematch').click()`);
  await sleep(400);
  check('rematch deals a fresh table', await evaluate(
    `document.querySelectorAll('#hand-you .card').length === 7 && window.__moonledger.state.round === 1`));
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  check('esc returns to cover', await evaluate(
    `!document.getElementById('screen-cover').classList.contains('hidden')`));

  // v4 staging: table shot must show RAISED + STREAK x2 together
  await navigate(base + '?shot=table&seed=1');
  await sleep(500);
  check('v4 table staging: RAISED chips + STREAK x2 +2 chip visible', await evaluate(
    `document.getElementById('you-bid').textContent.includes('RAISED') &&
     document.getElementById('rival-bid').textContent.includes('RAISED') &&
     !document.getElementById('you-streak').classList.contains('hidden') &&
     document.getElementById('you-streak').textContent.includes('STREAK ×2 +2') &&
     document.getElementById('forecast').textContent.includes('STREAK ×2') &&
     document.getElementById('score-you').textContent === '24'`));
  await navigate(base + '?shot=win&seed=1');
  await sleep(500);
  check('v4 win staging: 51-30 with streak stats', await evaluate(
    `document.getElementById('end-score').textContent.includes('51') &&
     document.getElementById('end-detail').textContent.includes('STREAK')`));

  if (process.argv.includes('--shots')) {
    for (const [name, q] of [['1-cover.jpg', 'cover'], ['2-table.jpg', 'table'], ['3-win.jpg', 'win'], ['4-loss.jpg', 'loss']]) {
      await navigate(`${base}?shot=${q}&seed=1`);
      await sleep(500);
      const bytes = await shot(name);
      check(`${name} within 262144 cap`, bytes <= 262144);
    }
  }
  check('zero console errors', consoleErrors.length === 0);
  if (consoleErrors.length) console.log('console errors:', consoleErrors);
  console.log(`playtest done: ${checks} checks, ${consoleErrors.length} console errors`);
} finally {
  chrome.kill(); server.kill();
}
