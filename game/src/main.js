// SPDX-License-Identifier: MIT
// MOONLEDGER — UI: cover, campaign/quick/daily modes, open-hand table,
// bid panel, trick staging, win/loss screens, deterministic ?shot= staging.
// v2: rivals talk (speech bubble + 7 expression states), the table shows
// trump rotation preview, a lantern trick-trail and the Moon Ledger panel
// (bid vs won per round), a synth music loop plays under the SFX, and the
// end screens celebrate with the full ledger, exact-bid streak and lit
// lanterns. Cover fan cards no longer overlap.
// v3: RAISE THE MOON — after both bids, a giant raise panel (exact +10 /
// miss -4) for the player, the rival's raise shown as a glowing ☾ chip,
// raise markers in the ledger and end screen, three giant hero suit cards
// on the cover, and bigger cards/portrait/scores everywhere for 300px.
// v4: DE-CLUTTER + LANTERN STREAK. The cover loses its paragraph, record
// line, flow chips and footer; the table loses side-panel small print;
// the freed space makes title/hook/hero cards/rivals/scores/trump/cards
// bigger. Consecutive exact bids chain a streak (+2/+4/+6/+8, miss
// resets) shown as one big ✦ STREAK chip that only appears at streak ≥1,
// plus streak markers in the ledger, round-end and end screens.
import {
  newMatch, placeBid, placeRaise, playCard, nextRound, aiBid, aiRaise, aiPlay, legalCards,
  trumpOf, estimateTricks, serializeMatch, deserializeMatch, SUIT_GLYPH,
  streakBonusFor, nextStreakBonus,
} from './engine.js';
import { RIVALS, CODEX, HOWTO, cardName, SUIT_NAMES } from './data.js';
import { sfx, setMuted, isMuted, startMusic, stopMusic } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const store = {
  get(k, d) { try { const v = localStorage.getItem('moonledger:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('moonledger:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem('moonledger:' + k); } catch { /* noop */ } },
};
let stats = store.get('stats', { w: 0, l: 0, exact: 0, bids: 0, streak: 0, unlocked: 1, dailyDone: '' });
let state = null;          // engine match state
let rival = RIVALS[0];
let mode = 'campaign';
let selected = null;       // selected card id (keyboard)
let staged = null;         // {player, card} shown before engine resolves
let showLast = false;      // keep last trick visible with winner glow
let busy = false;          // AI / animation in flight
let expression = 'neutral'; // neutral|bid|smug|happy|angry|shocked|exact|matchpoint
let speech = '';            // rival speech-bubble line
const timers = [];
const SPEED = params.get('fast') ? 0.12 : 1;
const later = (fn, ms) => { timers.push(setTimeout(fn, SHOT ? 0 : ms * SPEED)); };
const clearTimers = () => { while (timers.length) clearTimeout(timers.pop()); };

// ---------- stage scaling + scenery ----------
function fitStage() {
  const s = Math.min(innerWidth / 1280, innerHeight / 720);
  $('stage').style.transform = `translate(-50%,-50%) scale(${s})`;
}
addEventListener('resize', fitStage); fitStage();

function buildScenery(lit = 9) {
  const stars = $('stars'); stars.innerHTML = '';
  let seed = 42;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const el = document.createElement('i');
    el.style.left = `${rnd() * 100}%`; el.style.top = `${rnd() * 55}%`;
    el.style.animationDelay = `${rnd() * 2.5}s`;
    stars.appendChild(el);
  }
  const wrap = $('lanterns'); wrap.innerHTML = '';
  for (let i = 0; i < 9; i++) {
    const d = document.createElement('div');
    d.className = 'lantern' + (i < lit ? '' : ' dim');
    d.style.left = `${70 + i * 140}px`;
    d.style.animationDelay = `${i * 0.37}s`;
    d.innerHTML = `<div class="string" style="height:${18 + (i % 3) * 9}px"></div><div class="bulb"></div>`;
    wrap.appendChild(d);
  }
}

// ---------- card + portrait art (layered inline SVG, original) ----------
function faceSVG(kind, rank) {
  const eyes = '<circle cx="34" cy="42" r="3.4" fill="#292018"/><circle cx="46" cy="42" r="3.4" fill="#292018"/>';
  const smile = '<path d="M33 50 Q40 56 47 50" stroke="#292018" stroke-width="2.6" fill="none" stroke-linecap="round"/>';
  const crown = rank >= 11
    ? `<path d="M26 16 L32 6 L40 14 L48 6 L54 16 L52 22 L28 22 Z" fill="#f59e0b" stroke="#92400e" stroke-width="1.6"/>` : '';
  if (kind === 'sun') {
    let rays = '';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rays += `<line x1="${40 + Math.cos(a) * 24}" y1="${40 + Math.sin(a) * 24}" x2="${40 + Math.cos(a) * 36}" y2="${40 + Math.sin(a) * 36}" stroke="#f59e0b" stroke-width="5" stroke-linecap="round"/>`;
    }
    return `<svg viewBox="0 0 80 80">${rays}<circle cx="40" cy="40" r="23" fill="#ffd76a" stroke="#b45309" stroke-width="2.5"/>${eyes}${smile}${crown}</svg>`;
  }
  if (kind === 'moon')
    return `<svg viewBox="0 0 80 80"><path d="M54 10 A32 32 0 1 0 54 70 A25 25 0 1 1 54 10Z" fill="#c4b5fd" stroke="#5b21b6" stroke-width="2.5"/>
      <circle cx="30" cy="38" r="3.4" fill="#2e1065"/><path d="M24 49 Q30 54 37 49" stroke="#2e1065" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M62 16 l2.4 6 6 2.4 -6 2.4 -2.4 6 -2.4 -6 -6 -2.4 6 -2.4Z" fill="#fde68a"/>${crown}</svg>`;
  if (kind === 'tide')
    return `<svg viewBox="0 0 80 80"><path d="M6 52 Q20 30 38 40 Q58 51 74 34 L74 72 L6 72Z" fill="#2dd4bf" stroke="#0f766e" stroke-width="2.5"/>
      <path d="M6 40 Q24 20 44 30 Q62 39 74 24" stroke="#0d9488" stroke-width="5" fill="none" stroke-linecap="round"/>
      <circle cx="32" cy="52" r="3.4" fill="#042f2e"/><circle cx="46" cy="52" r="3.4" fill="#042f2e"/>
      <path d="M33 61 Q39 66 45 61" stroke="#042f2e" stroke-width="2.6" fill="none" stroke-linecap="round"/>${crown}</svg>`;
  if (kind === 'eclipse')
    return `<svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="30" fill="none" stroke="#f59e0b" stroke-width="4" stroke-dasharray="7 6"/>
      <circle cx="40" cy="40" r="21" fill="#1e1b4b"/><circle cx="33" cy="37" r="3" fill="#e9d5ff"/><circle cx="47" cy="37" r="3" fill="#e9d5ff"/>
      <path d="M33 47 Q40 52 47 47" stroke="#e9d5ff" stroke-width="2.6" fill="none" stroke-linecap="round"/></svg>`;
  if (kind === 'anchor')
    return `<svg viewBox="0 0 80 80"><circle cx="40" cy="13" r="7" fill="none" stroke="#075985" stroke-width="5"/>
      <line x1="40" y1="20" x2="40" y2="64" stroke="#075985" stroke-width="6" stroke-linecap="round"/>
      <line x1="24" y1="30" x2="56" y2="30" stroke="#075985" stroke-width="5" stroke-linecap="round"/>
      <path d="M14 46 Q16 68 40 68 Q64 68 66 46" stroke="#075985" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M14 46 l-4 -10 M14 46 l11 -3 M66 46 l4 -10 M66 46 l-11 -3" stroke="#075985" stroke-width="5" stroke-linecap="round"/></svg>`;
  return `<svg viewBox="0 0 80 80"><line x1="40" y1="4" x2="40" y2="14" stroke="#92400e" stroke-width="3"/>
    <ellipse cx="40" cy="42" rx="22" ry="27" fill="#ffd76a" stroke="#b45309" stroke-width="2.5"/>
    <path d="M24 24 Q40 34 56 24 M22 42 Q40 52 58 42 M24 60 Q40 50 56 60" stroke="#e8890c" stroke-width="2.4" fill="none"/>
    <circle cx="34" cy="40" r="3" fill="#451a03"/><circle cx="46" cy="40" r="3" fill="#451a03"/>
    <path d="M34 48 Q40 53 46 48" stroke="#451a03" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <rect x="32" y="12" width="16" height="6" rx="3" fill="#92400e"/><rect x="32" y="66" width="16" height="6" rx="3" fill="#92400e"/></svg>`;
}

export function cardEl(card, opts = {}) {
  const d = document.createElement('div');
  d.className = `card ${card.suit}${opts.small ? ' small' : ''}${opts.cls ? ' ' + opts.cls : ''}`;
  d.dataset.cardId = card.id;
  d.title = cardName(card);
  const pips = '✦'.repeat(card.kind === 'suit' ? Math.ceil(card.rank / 4) : 3);
  d.innerHTML = `<div class="rank">${card.rank}</div><div class="glyph">${SUIT_GLYPH[card.suit]}</div>
    <div class="art">${faceSVG(card.kind === 'suit' ? card.suit : card.kind, card.rank)}</div>
    <div class="cname">${cardName(card).toUpperCase()}</div><div class="pips">${pips}</div>`;
  return d;
}

function portraitSVG(r, expr = 'neutral', size = 150) {
  const idx = RIVALS.indexOf(r);
  // Seven readable moods: neutral, bid (one brow up), smug (half-lidded
  // grin), happy, angry, shocked (O mouth + sweat), exact (star sparkle),
  // matchpoint (determined grin). Brows + mouth + eyes all change.
  const mouth = {
    happy: 'M52 82 Q66 94 80 82', smug: 'M54 86 Q68 93 80 83',
    angry: 'M54 90 Q66 80 78 90', shocked: 'M60 84 Q66 79 72 84 Q72 92 66 92 Q60 92 60 84',
    exact: 'M50 81 Q66 97 82 81', matchpoint: 'M53 88 Q66 94 79 87',
    bid: 'M56 87 Q67 91 78 85',
  }[expr] ?? 'M55 86 Q66 90 77 86';
  const browPath = {
    angry: 'M44 56 L58 62 M88 56 L74 62', matchpoint: 'M44 55 L58 60 M88 55 L74 60',
    shocked: 'M45 52 Q52 48 59 52 M73 52 Q80 48 87 52',
    bid: 'M45 52 Q52 48 59 53 M73 58 Q80 55 87 58',
    smug: 'M45 59 Q52 56 59 59 M73 59 Q80 56 87 59',
  }[expr] ?? 'M45 57 Q52 53 59 57 M73 57 Q80 53 87 57';
  const brows = `<path d="${browPath}" stroke="#292018" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
  const eyeR = expr === 'shocked' ? 5.2 : expr === 'smug' ? 2.6 : 4;
  const extra = expr === 'shocked'
    ? '<path d="M98 52 q5 9 0 13 q-5 -4 0 -13" fill="#7dd3fc"/>'
    : expr === 'exact'
      ? '<path d="M100 40 l2.6 6.4 6.4 2.6 -6.4 2.6 -2.6 6.4 -2.6 -6.4 -6.4 -2.6 6.4 -2.6Z" fill="#ffd76a"/>'
      : expr === 'matchpoint'
        ? '<path d="M30 44 l7 7 M37 44 l-7 7" stroke="#fb7185" stroke-width="3" stroke-linecap="round"/>' : '';
  const hairStyles = [
    `<path d="M34 58 Q30 14 66 12 Q102 14 98 58 L88 58 Q90 30 66 28 Q42 30 44 58Z" fill="${r.hair}"/>`,
    `<circle cx="40" cy="30" r="17" fill="${r.hair}"/><circle cx="66" cy="18" r="19" fill="${r.hair}"/><circle cx="92" cy="30" r="17" fill="${r.hair}"/>`,
    `<path d="M36 66 L44 10 L58 34 L66 6 L76 34 L90 10 L96 66 L84 66 L82 38 L50 38 L48 66Z" fill="${r.hair}"/>`,
    `<path d="M28 44 Q66 22 104 44 L100 54 Q66 38 32 54Z" fill="${r.hair}"/><rect x="52" y="16" width="28" height="22" rx="5" fill="${r.hair}"/>`,
    `<path d="M32 96 Q24 20 66 12 Q108 20 100 96 L88 96 Q94 34 66 30 Q38 34 44 96Z" fill="${r.hair}"/>
     <path d="M48 18 l4 9 9 1 -7 6 2 9 -8 -5 -8 5 2 -9 -7 -6 9 -1Z" fill="${r.accent}"/>`,
  ];
  const accessory = [
    `<circle cx="36" cy="76" r="5" fill="${r.accent}"/><circle cx="96" cy="76" r="5" fill="${r.accent}"/>`,
    `<circle cx="66" cy="34" r="7" fill="${r.accent}" stroke="#92400e" stroke-width="2"/>`,
    `<path d="M44 66 l-8 14 M88 66 l8 14" stroke="${r.accent}" stroke-width="4" stroke-linecap="round"/>`,
    `<circle cx="92" cy="66" r="9" fill="none" stroke="${r.accent}" stroke-width="3.4"/>`,
    `<path d="M40 108 Q66 122 92 108" stroke="${r.accent}" stroke-width="4" fill="none"/><circle cx="66" cy="117" r="6" fill="${r.accent}"/>`,
  ];
  return `<svg width="${size}" height="${size * 1.08}" viewBox="0 0 132 142">
    <ellipse cx="66" cy="70" rx="60" ry="66" fill="${r.hue}33"/>
    <path d="M18 142 Q26 104 66 102 Q106 104 114 142Z" fill="${r.robe}"/>
    <path d="M52 104 L66 126 L80 104 L72 102 L66 112 L60 102Z" fill="${r.accent}"/>
    <rect x="56" y="88" width="20" height="18" rx="7" fill="${r.skin}"/>
    <ellipse cx="66" cy="64" rx="31" ry="35" fill="${r.skin}"/>
    ${hairStyles[idx]}${brows}
    <circle cx="52" cy="68" r="${eyeR}" fill="#292018"/><circle cx="80" cy="68" r="${eyeR}" fill="#292018"/>
    <circle cx="53.5" cy="66.5" r="1.4" fill="#fff"/><circle cx="81.5" cy="66.5" r="1.4" fill="#fff"/>
    <ellipse cx="44" cy="79" rx="6" ry="3.6" fill="#f59e0b55"/><ellipse cx="88" cy="79" rx="6" ry="3.6" fill="#f59e0b55"/>
    <path d="${mouth}" stroke="#7c2d12" stroke-width="3.2" fill="${expr === 'shocked' ? '#7c2d12' : 'none'}" stroke-linecap="round"/>
    ${extra}${accessory[idx]}</svg>`;
}

// ---------- cover ----------
function showScreen(name) {
  $('scope-strip').classList.toggle('hidden', name !== 'cover');
  for (const s of ['cover', 'table', 'end']) $('screen-' + s).classList.toggle('hidden', s !== name);
}
function renderCover() {
  showScreen('cover'); buildScenery(9);
  // v3 hero: the three suits as GIANT cards — sun, moon (centre, raised,
  // the one you raise), tide. One glance = the whole trump rotation.
  const fanCards = [
    { id: 'sun-12', suit: 'sun', rank: 12, kind: 'suit' },
    { id: 'moon-12', suit: 'moon', rank: 12, kind: 'suit' },
    { id: 'tide-12', suit: 'tide', rank: 12, kind: 'suit' },
  ];
  const fan = $('cover-fan'); fan.innerHTML = '';
  fanCards.forEach((c, i) => {
    const el = cardEl(c, { cls: 'hero' });
    el.style.transform = `rotate(${(i - 1) * 7}deg) translateY(${i === 1 ? -16 : 18}px)`;
    el.style.left = `calc(50% + ${(i - 1) * 188}px)`;
    el.style.zIndex = i === 1 ? 3 : i;
    fan.appendChild(el);
  });
  const row = $('rival-row'); row.innerHTML = '';
  RIVALS.forEach((r, i) => {
    const locked = i >= stats.unlocked && !SHOT;
    const d = document.createElement('div');
    d.className = 'rival-card' + (locked ? ' locked' : '');
    d.innerHTML = `${portraitSVG(r, ['happy', 'smug', 'bid', 'matchpoint', 'exact'][i], 94)}<div class="r-name">${locked ? '🔒 ' : ''}${r.name}</div>
      <div class="r-stars">${'★'.repeat(r.difficulty)}${'☆'.repeat(3 - r.difficulty)}</div>`;
    d.title = locked ? 'Beat the previous rival to unlock' : `${r.trait} Click to duel.`;
    if (!locked) d.onclick = () => { sfx.click(); startMatch(r, 'campaign'); };
    row.appendChild(d);
  });
  $('btn-continue').classList.toggle('hidden', !!SHOT || !store.get('saved', null));
}

// ---------- match flow ----------
function say(moment, expr) {
  speech = rival.lines?.[moment] ?? rival.quote;
  if (expr) expression = expr;
}
function startMatch(r, m, seed = (Math.random() * 2 ** 31) | 0, difficulty = r.difficulty) {
  clearTimers();
  rival = r; mode = m; busy = false; staged = null; showLast = false; selected = null;
  expression = 'bid'; speech = r.quote;
  state = newMatch(seed, r.id, difficulty);
  rivalBidAtDeal();
  showScreen('table'); buildScenery(9);
  sfx.deal();
  renderTable(true);
  saveMatch();
}
function rivalBidAtDeal() {
  if (state.phase === 'bid' && state.bids[1] === null) {
    placeBid(state, 1, aiBid(state, 1, rival.personality));
    const close = Math.abs(state.scores[0] - state.scores[1]) <= 6;
    if (state.round === 5 && close) say('matchpoint', 'matchpoint');
    else say('bid', 'bid');
  }
}
// The rival commits to its raise first, in the open — then you decide
// with full information, which is the whole game.
function rivalRaiseDecision() {
  if (state.phase === 'raise' && state.raises[1] === null) {
    const raised = aiRaise(state, 1, rival.personality);
    placeRaise(state, 1, raised);
    if (raised) say('raise', 'matchpoint');
  }
}
function humanRaise(raise) {
  if (!state || state.phase !== 'raise' || busy) return;
  rivalRaiseDecision();
  placeRaise(state, 0, raise);
  if (raise) { sfx.raise(); burst(); } else sfx.bid();
  saveMatch(); renderTable();
  maybeAiTurn();
}
function saveMatch() {
  if (SHOT || !state || state.phase === 'done') return;
  store.set('saved', { state: serializeMatch(state), rivalId: rival.id, mode });
}
function forecastText() {
  if (!state) return '';
  if (state.phase === 'bid') return `${rival.name} bid ${state.bids[1]} — read both hands, then call yours`;
  if (state.phase === 'raise') return `Bids in: you ${state.bids[0]} · ${rival.name} ${state.bids[1]}${state.raises[1] ? ' ☾ RAISED' : ''} — raise the moon?`;
  if (state.phase !== 'play') return '';
  const need = state.bids[0] - state.tricksWon[0];
  const left = state.hands[0].length + (state.trick[0] ? 0 : 0);
  let base;
  if (staged || state.trick[0] || state.trick[1]) base = 'Trick in the middle…';
  else if (state.turn === 0) base = state.leader === 0 ? 'Your lead' : 'Your play — follow suit if you can';
  else base = `${rival.name} is thinking…`;
  const streakNext = nextStreakBonus(state.streaks?.[0] ?? 0);
  const exactPay = (state.raises?.[0] ? '+10 ☾' : '+5') + (streakNext ? ` +${streakNext} ✦` : '');
  const bidPart = need > 0 ? `need ${need} more trick${need > 1 ? 's' : ''} for EXACT ${exactPay}`
    : need === 0 ? `EXACT BID MADE ${exactPay} — lose the rest!` : `bid busted by ${-need} — limit the damage`;
  return `${base} · ${bidPart} (${left} cards left)`;
}

function renderTable(dealAnim = false) {
  if (!state) return;
  const trump = trumpOf(state);
  $('score-you').textContent = state.scores[0];
  $('score-rival').textContent = state.scores[1];
  $('pips-you').textContent = '✦'.repeat(state.tricksWon[0]) + '·'.repeat(Math.max(0, 7 - state.tricksWon[0] - state.hands[0].length));
  $('pips-rival').textContent = '·'.repeat(Math.max(0, 7 - state.tricksWon[1] - state.hands[1].length)) + '✦'.repeat(state.tricksWon[1]);
  $('round-label').textContent = `ROUND ${state.round} / 5 · ${mode.toUpperCase()}`;
  const tb = $('trump-banner');
  const nextTrump = ['sun', 'moon', 'tide'][state.round % 3];
  tb.innerHTML = `TRUMP ${SUIT_GLYPH[trump]} ${SUIT_NAMES[trump]} <span id="trump-next">→ next ${SUIT_GLYPH[nextTrump]} ${SUIT_NAMES[nextTrump]}</span>`;
  tb.style.color = trump === 'sun' ? '#fbbf24' : trump === 'moon' ? '#c4b5fd' : '#2dd4bf';
  $('forecast').textContent = forecastText();
  $('rival-score-name').textContent = rival.name;
  $('rival-speech').textContent = speech ? `“${speech}”` : '';
  $('rival-portrait').innerHTML = portraitSVG(rival, expression, 172);
  $('rival-name').textContent = rival.name;
  // Lantern Streak chip: big, and only on screen while a streak burns —
  // zero streak adds zero clutter. ×2 +2 = the bonus that streak banked;
  // the forecast pill prices the NEXT exact.
  const streakChip = (el, p) => {
    const s = state.streaks?.[p] ?? 0;
    el.classList.toggle('hidden', s < 1);
    if (s >= 1) el.textContent = `✦ STREAK ×${s}${streakBonusFor(s) ? ` +${streakBonusFor(s)}` : ''}`;
  };
  streakChip($('rival-streak'), 1);
  streakChip($('you-streak'), 0);
  const chip = (el, p) => {
    const b = state.bids[p];
    const raised = state.raises?.[p] === true;
    el.textContent = b === null ? 'BID —'
      : raised ? `☾ RAISED ${b} · WON ${state.tricksWon[p]}`
      : `BID ${b} · WON ${state.tricksWon[p]}`;
    el.className = 'bid-chip' + (raised ? ' raised' : '')
      + (b !== null && state.tricksWon[p] === b && state.phase === 'play' ? ' exact'
      : b !== null && state.tricksWon[p] > b ? ' bust' : '');
  };
  chip($('rival-bid'), 1); chip($('you-bid'), 0);
  $('trick-count').innerHTML = `EXACT <b style="color:#ffd76a">${state.exactBids[0]}—${state.exactBids[1]}</b> · ☾ <b style="color:#c4b5fd">${state.raisesWon?.[0] ?? 0}—${state.raisesWon?.[1] ?? 0}</b>`;
  // Lantern trail: one lantern per trick this round, gold = yours.
  const trail = state.trickTrail ?? [];
  $('trick-trail').innerHTML = Array.from({ length: 7 }, (_, i) =>
    i < trail.length
      ? `<span class="trail-lamp ${trail[i] === 0 ? 'you' : 'rival'}">✦</span>`
      : '<span class="trail-lamp empty">·</span>').join('')
    + `<span class="trail-label">${state.tricksWon[0]}–${state.tricksWon[1]}</span>`;
  // The Moon Ledger: bid vs won for every round, current round live.
  const ledgerRows = state.history.map((h) =>
    `<div class="ledger-row"><span>R${h.round} ${SUIT_GLYPH[h.trump]}${h.raises?.[0] ? ' ☾' : ''}</span><span>${h.bids[0]}→${h.tricks[0]}${h.streakBonus?.[0] ? ` ✦+${h.streakBonus[0]}` : ''}</span>` +
    `<b class="${h.tricks[0] === h.bids[0] ? 'exact' : ''}">${h.gained[0] >= 0 ? '+' : ''}${h.gained[0]}${h.tricks[0] === h.bids[0] ? ' ✓' : ''}</b></div>`);
  if (state.phase !== 'done')
    ledgerRows.push(`<div class="ledger-row live"><span>R${state.round} ${SUIT_GLYPH[trump]}${state.raises?.[0] ? ' ☾' : ''}</span><span>${state.bids[0] ?? '—'}→${state.tricksWon[0]}</span><b>…</b></div>`);
  $('moon-ledger').innerHTML = '<div class="ledger-title">☾ LEDGER</div>' + ledgerRows.join('');

  const leadCard = state.trick[state.leader];
  const myLegal = state.phase === 'play' && state.turn === 0 && !busy
    ? new Set(legalCards(state.hands[0], state.leader === 0 ? null : leadCard, trump).map((c) => c.id))
    : new Set();
  const renderHand = (el, hand, mine) => {
    el.innerHTML = '';
    hand.forEach((card, i) => {
      const cls = [];
      if (dealAnim) cls.push('deal');
      if (mine && state.phase === 'play' && state.turn === 0 && !busy)
        cls.push(myLegal.has(card.id) ? 'legal' : 'illegal');
      if (mine && selected === card.id) cls.push('selected');
      const c = cardEl(card, { small: !mine, cls: cls.join(' ') });
      if (dealAnim) c.style.animationDelay = `${i * 0.055}s`;
      if (mine) c.onclick = () => humanPlay(card.id);
      el.appendChild(c);
    });
  };
  renderHand($('hand-rival'), state.hands[1], false);
  renderHand($('hand-you'), state.hands[0], true);
  $('rival-hand-label').textContent = `${rival.name} — OPEN HAND`;

  // trick zone
  const slotYou = $('slot-you'), slotRival = $('slot-rival');
  slotYou.innerHTML = '<div class="slot-tag">YOU</div>';
  slotRival.innerHTML = `<div class="slot-tag">${rival.name}</div>`;
  const shown = [null, null];
  if (showLast && state.lastTrick) { shown[0] = state.lastTrick.cards[0]; shown[1] = state.lastTrick.cards[1]; }
  else { shown[0] = state.trick[0]; shown[1] = state.trick[1]; }
  if (staged) shown[staged.player] = staged.card;
  [[0, slotYou], [1, slotRival]].forEach(([p, slot]) => {
    if (!shown[p]) return;
    const cls = showLast && state.lastTrick ? (state.lastTrick.winner === p ? 'winner' : 'loser') : '';
    slot.appendChild(cardEl(shown[p], { cls }));
  });
  const banner = $('trick-banner');
  if (showLast && state.lastTrick) {
    const w = state.lastTrick.winner;
    const anchor = state.lastTrick.cards.some((c) => c.kind === 'anchor');
    banner.innerHTML = w === 0
      ? `<span class="big">TRICK YOURS ✦</span>${anchor ? '<br>Anchor reversed it!' : ''}`
      : `<span class="big bad">${rival.name} TAKES IT</span>${anchor ? '<br>Anchor reversed it!' : ''}`;
  } else if (state.phase === 'bid') banner.innerHTML = `Trump is ${SUIT_GLYPH[trump]} ${SUIT_NAMES[trump]}<br><span style="font-size:17px">then: ☾ raise?</span>`;
  else if (state.phase === 'raise') banner.innerHTML = state.raises[1]
    ? `<span class="big bad">${rival.name} RAISED ☾</span><br>exact +10 for them`
    : `${rival.name} kept it plain<br><span style="font-size:17px">your call…</span>`;
  else banner.textContent = state.turn === 0 ? '▶ YOUR MOVE' : `${rival.name} TO PLAY`;

  // bid panel
  const bp = $('bid-panel');
  if (state.phase === 'bid' && state.bids[0] === null) {
    bp.classList.remove('hidden');
    const bb = $('bid-buttons'); bb.innerHTML = '';
    for (let b = 0; b <= 7; b++) {
      const btn = document.createElement('button');
      btn.className = 'bid-btn'; btn.textContent = b;
      btn.onclick = () => humanBid(b);
      bb.appendChild(btn);
    }
    const est = estimateTricks(state.hands[0], state.hands[1], trump);
    const streakNext = nextStreakBonus(state.streaks?.[0] ?? 0);
    $('bid-hint').textContent = `Hand reads ~${est.toFixed(1)} · ${rival.name} bid ${state.bids[1]} · exact +5${streakNext ? ` +${streakNext} streak ✦` : ''}, then ☾ raise to +10`;
  } else bp.classList.add('hidden');

  // Raise the Moon panel: rival has committed, now the player decides.
  const rp = $('raise-panel');
  if (state.phase === 'raise' && state.raises[0] === null) {
    rp.classList.remove('hidden');
    const est = estimateTricks(state.hands[0], state.hands[1], trump);
    const streakNext = nextStreakBonus(state.streaks?.[0] ?? 0);
    $('raise-read').textContent =
      `You bid ${state.bids[0]} (reads ~${est.toFixed(1)})${streakNext ? ` · streak exact +${streakNext} ✦` : ''} · ${rival.name} bid ${state.bids[1]}${state.raises[1] ? ' and RAISED ☾' : ', kept plain'}`;
  } else rp.classList.add('hidden');
  $('status').textContent = forecastText();
}

function humanBid(b) {
  if (!state || state.phase !== 'bid' || busy) return;
  placeBid(state, 0, b);
  sfx.bid();
  rivalRaiseDecision(); // rival commits its raise in the open, then you call
  saveMatch(); renderTable();
}
function humanPlay(cardId) {
  if (!state || state.phase !== 'play' || state.turn !== 0 || busy) return;
  const card = state.hands[0].find((c) => c.id === cardId);
  if (!card) return;
  const lead = state.trick[state.leader];
  const legal = legalCards(state.hands[0], state.leader === 0 ? null : lead, trumpOf(state));
  if (!legal.some((c) => c.id === cardId)) {
    $('forecast').textContent = `Must follow ${SUIT_NAMES[lead.suit] ?? 'the led suit'} — specials (◐ ⚓ ✦) are always legal`;
    return;
  }
  selected = null;
  if (state.leader === 0) {
    playCard(state, 0, cardId); sfx.play(); saveMatch(); renderTable();
    maybeAiTurn();
  } else {
    resolveFollower(0, card);
  }
}
function maybeAiTurn() {
  if (!state || state.phase !== 'play' || state.turn !== 1 || busy) return;
  busy = true; renderTable();
  later(() => {
    const card = aiPlay(state, 1, rival.personality);
    if (state.leader === 1) {
      playCard(state, 1, card.id); sfx.flip(); busy = false;
      saveMatch(); renderTable();
    } else {
      busy = false;
      resolveFollower(1, card);
    }
  }, 720);
}
function resolveFollower(player, card) {
  busy = true;
  staged = { player, card };
  // remove visually from hand by staging: engine still holds it until resolve
  const hand = state.hands[player];
  const idx = hand.findIndex((c) => c.id === card.id);
  const [removed] = hand.splice(idx, 1);
  sfx.play(); renderTable();
  later(() => {
    hand.splice(idx, 0, removed); // restore so engine validates normally
    const { winner } = playCard(state, player, card.id);
    staged = null; showLast = true;
    const anchored = state.lastTrick.cards.some((c) => c.kind === 'anchor');
    if (state.tricksWon[0] === state.bids[0] && state.hands[0].length > 0) say('exact', 'shocked');
    else if (state.tricksWon[0] > state.bids[0]) say('bust', 'smug');
    else if (winner === 1) say('trickWin', state.tricksWon[1] === state.bids[1] ? 'exact' : 'smug');
    else say('trickLose', anchored ? 'shocked' : 'angry');
    if (card.kind === 'anchor' || state.lastTrick.cards.some((c) => c.kind === 'anchor')) sfx.anchor();
    else if (winner === 0) sfx.trickWin(); else sfx.trickLose();
    if (winner === 0) burst();
    saveMatch(); renderTable();
    later(() => {
      showLast = false; busy = false;
      if (expression !== 'matchpoint') expression = 'neutral';
      if (state.phase === 'roundEnd') return roundEndPanel();
      if (state.phase === 'done') return endMatch();
      renderTable(); maybeAiTurn();
    }, 1050);
  }, 620);
}
function burst() {
  const wrap = $('particles');
  for (let i = 0; i < 22; i++) {
    const s = document.createElement('div');
    s.className = 'spark';
    s.style.left = `${560 + Math.random() * 180}px`;
    s.style.top = `${430 + Math.random() * 40}px`;
    s.style.setProperty('--dx', `${(Math.random() - 0.5) * 220}px`);
    wrap.appendChild(s);
    setTimeout(() => s.remove(), 1600);
  }
}
function roundEndPanel() {
  const h = state.history[state.history.length - 1];
  const exact = (p) => h.tricks[p] === h.bids[p];
  if (exact(0) && (h.streaks?.[0] ?? 0) >= 2) { sfx.streak(h.streaks[0]); say('streak', 'exact'); burst(); }
  else if (exact(0)) sfx.exact(); else sfx.roundEnd();
  const streakNote = (p) => h.streakBonus?.[p] ? ` <b style="color:#ffd76a">✦ STREAK ×${h.streaks[p]} +${h.streakBonus[p]}</b>` : '';
  openOverlay(`<h2>Round ${h.round} — trump was ${SUIT_GLYPH[h.trump]} ${SUIT_NAMES[h.trump]}</h2>
    <p>You bid <b>${h.bids[0]}</b>${h.raises?.[0] ? ' <b style="color:#c4b5fd">☾ RAISED</b>' : ''}, won <b>${h.tricks[0]}</b> tricks ${exact(0) ? `<b style="color:#4ade80">— EXACT! ${h.raises?.[0] ? '+10 raised bonus ☾' : '+5 bonus'}</b>${streakNote(0)}` : `— miss by ${Math.abs(h.tricks[0] - h.bids[0])}${h.raises?.[0] ? ' at raised −4/trick' : ''}`}
       → <b>${h.gained[0] >= 0 ? '+' : ''}${h.gained[0]}</b> lanterns.</p>
    <p>${rival.name} bid <b>${h.bids[1]}</b>${h.raises?.[1] ? ' <b style="color:#c4b5fd">☾ RAISED</b>' : ''}, won <b>${h.tricks[1]}</b> ${exact(1) ? `— exact!${streakNote(1)}` : ''} → <b>${h.gained[1] >= 0 ? '+' : ''}${h.gained[1]}</b>.</p>
    <p style="font-size:24px">Score&nbsp; <b>${state.scores[0]} — ${state.scores[1]}</b>&nbsp; · next trump ${SUIT_GLYPH[['sun','moon','tide'][state.round % 3]]} ${SUIT_NAMES[['sun','moon','tide'][state.round % 3]]}</p>
    <button class="btn primary" id="ov-next">▶ ROUND ${state.round + 1} — DEAL</button>`);
  $('ov-next').onclick = () => {
    closeOverlay(); nextRound(state); rivalBidAtDeal();
    sfx.deal(); saveMatch(); renderTable(true);
  };
  renderTable();
}
function endMatch() {
  const won = state.winner === 0;
  store.del('saved');
  if (!SHOT) {
    stats.w += won ? 1 : 0; stats.l += won ? 0 : 1;
    stats.exact += state.exactBids[0]; stats.bids += 5;
    stats.streak = won ? stats.streak + 1 : 0;
    const idx = RIVALS.indexOf(rival);
    if (won && mode === 'campaign') stats.unlocked = Math.max(stats.unlocked, Math.min(5, idx + 2));
    if (mode === 'daily') stats.dailyDone = new Date().toDateString();
    store.set('stats', stats);
  }
  if (won) { sfx.win(); burst(); burst(); } else sfx.lose();
  buildScenery(won ? 9 : 3);
  showScreen('end');
  $('end-title').textContent = won ? 'MATCH WON ✦' : 'MATCH LOST';
  $('end-title').className = won ? '' : 'lost';
  $('end-score').textContent = `${state.scores[0]} — ${state.scores[1]}`;
  // lantern streaks inside this match (engine-tracked best chains)
  const bestStreak = state.bestStreaks?.[0] ?? 0;
  const rivalBestStreak = state.bestStreaks?.[1] ?? 0;
  $('end-detail').innerHTML =
    `EXACT <b>${state.exactBids[0]}—${state.exactBids[1]}</b> · ☾ RAISES <b>${state.raisesWon?.[0] ?? 0}—${state.raisesWon?.[1] ?? 0}</b> · ✦ STREAK <b>×${bestStreak}—×${rivalBestStreak}</b>
     ${state.sudden ? `<br>Tied — sudden lantern: ${cardName(state.sudden.cards[0])} vs ${cardName(state.sudden.cards[1])}.` : ''}`;
  $('end-history').innerHTML = state.history.map((h) =>
    `<div class="hist-cell${h.tricks[0] === h.bids[0] ? ' exact' : ''}${h.raises?.[0] ? ' raised' : ''}">R${h.round} ${SUIT_GLYPH[h.trump]}${h.raises?.[0] ? ' ☾' : ''}<br>` +
    `you ${h.bids[0]}→${h.tricks[0]}${h.tricks[0] === h.bids[0] ? ' ✓' : ''}${h.streakBonus?.[0] ? ` ✦+${h.streakBonus[0]}` : ''}<br>` +
    `${rival.name.split(' ').pop()} ${h.bids[1]}→${h.tricks[1]}${h.raises?.[1] ? ' ☾' : ''}${h.streakBonus?.[1] ? ` ✦+${h.streakBonus[1]}` : ''}<br>` +
    `<b>${h.gained[0] >= 0 ? '+' : ''}${h.gained[0]} · ${h.scores[0]}–${h.scores[1]}</b></div>`).join('');
  $('end-portrait').innerHTML = portraitSVG(rival, won ? 'shocked' : 'smug', 262)
    + `<div style="font-size:20px;font-weight:900;color:#ffeec2">${rival.name}</div><div style="color:#a5b4d4;font-style:italic">${rival.title}</div>`;
  $('end-lanterns').textContent = '✦'.repeat(won ? 9 : 3) + '·'.repeat(won ? 0 : 6);
  const idx = RIVALS.indexOf(rival);
  $('btn-next-rival').classList.toggle('hidden', !(won && idx < 4));
}

// ---------- overlays ----------
function openOverlay(html) { $('overlay-body').innerHTML = html; $('overlay').classList.remove('hidden'); }
function closeOverlay() { $('overlay').classList.add('hidden'); }
$('overlay-close').onclick = closeOverlay;
$('overlay').addEventListener('click', (e) => { if (e.target.id === 'overlay') closeOverlay(); });

function howtoPanel() {
  openOverlay(`<h2>How to Play — MOONLEDGER</h2>` + HOWTO.map((s) =>
    `<p><b style="color:#ffd76a">${s.title}</b><br>${s.body}</p>`).join('') +
    `<p>Match = 5 rounds × 7 tricks. Higher lantern total wins; a tie goes to a sudden-lantern trick.
     Keys: <b>0–7</b> bid, <b>R</b> raise the moon, <b>K</b> keep, <b>1–7</b> select card, <b>Enter</b> play, <b>Esc</b> menu, <b>M</b> mute. Mouse works everywhere.</p>
     <button class="btn primary" id="ov-play">▶ DUEL ${RIVALS[Math.min(stats.unlocked, 5) - 1].name}</button>`);
  $('ov-play').onclick = () => { closeOverlay(); startMatch(RIVALS[Math.min(stats.unlocked, 5) - 1], 'campaign'); };
}
function codexPanel() {
  const sample = { eclipse: { id: 'e', suit: 'eclipse', rank: 7, kind: 'eclipse' },
    anchor: { id: 'a', suit: 'anchor', rank: 1, kind: 'anchor' },
    lantern: { id: 'l', suit: 'lantern', rank: 10, kind: 'lantern' },
    sun: { id: 's', suit: 'sun', rank: 12, kind: 'suit' },
    moon: { id: 'm', suit: 'moon', rank: 11, kind: 'suit' } };
  openOverlay(`<h2>Codex — the 42-card deck</h2>
    <p>☀ SUN · ☾ MOON · ≈ TIDE, ranks 1–12 each (11 = Keeper, 12 = Sovereign), plus six specials:</p>` +
    CODEX.map((c) => `<div class="row"><div style="flex:none">${''}</div><p style="margin:0"><b style="color:#ffd76a">${c.name}</b> — ${c.rule}</p></div>`).join(''));
  // swap in real mini cards
  const rows = $('overlay-body').querySelectorAll('.row');
  CODEX.forEach((c, i) => rows[i].firstChild.appendChild(cardEl(sample[c.kind], { small: true })));
}
function quickPanel() {
  let diff = 2, pick = RIVALS[1];
  const draw = () => {
    openOverlay(`<h2>Quick Duel</h2><p>Pick a rival and a difficulty. Casual misbids and blunders;
      Master simulates the rest of every round before playing.</p>
      <div class="diff-row">${RIVALS.map((r, i) => `<button class="btn ${r === pick ? 'sel' : ''}" data-r="${i}">${r.name}</button>`).join('')}</div>
      <div class="diff-row">${['CASUAL', 'SHARP', 'MASTER'].map((d, i) => `<button class="btn ${diff === i + 1 ? 'sel' : ''}" data-d="${i + 1}">${'★'.repeat(i + 1)} ${d}</button>`).join('')}</div>
      <button class="btn primary" id="ov-start">⚔ START DUEL vs ${pick.name}</button>`);
    $('overlay-body').querySelectorAll('[data-r]').forEach((b) => b.onclick = () => { pick = RIVALS[+b.dataset.r]; draw(); });
    $('overlay-body').querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { diff = +b.dataset.d; draw(); });
    $('ov-start').onclick = () => { closeOverlay(); startMatch(pick, 'quick', (Math.random() * 2 ** 31) | 0, diff); };
  };
  draw();
}

// ---------- wiring ----------
$('btn-campaign').onclick = () => { sfx.click(); startMatch(RIVALS[Math.min(stats.unlocked, 5) - 1], 'campaign'); };
$('btn-quick').onclick = () => { sfx.click(); quickPanel(); };
$('btn-howto').onclick = () => { sfx.click(); howtoPanel(); };
$('btn-codex').onclick = () => { sfx.click(); codexPanel(); };
$('btn-daily').onclick = () => {
  sfx.click();
  const d = new Date();
  const seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  startMatch(RIVALS[seed % 5], 'daily', seed * 7919, 2);
};
$('btn-continue').onclick = () => {
  const saved = store.get('saved', null);
  if (!saved) return;
  rival = RIVALS.find((r) => r.id === saved.rivalId) ?? RIVALS[0];
  mode = saved.mode ?? 'campaign';
  state = deserializeMatch(saved.state);
  state.raises ??= [null, null]; state.raisesWon ??= [0, 0]; // pre-v3 saves
  state.streaks ??= [0, 0]; state.bestStreaks ??= [0, 0]; state.streakBonusTotal ??= [0, 0]; // pre-v4 saves
  busy = false; staged = null; showLast = false;
  rivalRaiseDecision();
  showScreen('table'); buildScenery(9); renderTable();
  maybeAiTurn();
};
$('btn-raise').onclick = () => humanRaise(true);
$('btn-keep').onclick = () => humanRaise(false);
$('btn-menu').onclick = () => { clearTimers(); busy = false; renderCover(); };
$('btn-end-menu').onclick = () => renderCover();
$('btn-rematch').onclick = () => startMatch(rival, mode);
$('btn-next-rival').onclick = () => startMatch(RIVALS[Math.min(4, RIVALS.indexOf(rival) + 1)], 'campaign');
const toggleMute = () => {
  setMuted(!isMuted());
  $('btn-mute').textContent = isMuted() ? '♪ SOUND OFF' : '♪ SOUND ON';
  if (!isMuted()) startMusic();
};
$('btn-mute').onclick = toggleMute;
// Music starts on the first real gesture (browser autoplay rules).
addEventListener('pointerdown', () => { if (!SHOT) startMusic(); }, { once: false });
addEventListener('keydown', () => { if (!SHOT) startMusic(); });

addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') return toggleMute();
  if (e.key === 'Escape') {
    if (!$('overlay').classList.contains('hidden')) return closeOverlay();
    clearTimers(); busy = false; return renderCover();
  }
  if (!state || $('screen-table').classList.contains('hidden')) return;
  if (state.phase === 'bid' && /^[0-7]$/.test(e.key)) return humanBid(+e.key);
  if (state.phase === 'raise' && (e.key === 'r' || e.key === 'R')) return humanRaise(true);
  if (state.phase === 'raise' && (e.key === 'k' || e.key === 'K')) return humanRaise(false);
  if (/^[1-7]$/.test(e.key)) {
    const card = state.hands[0][+e.key - 1];
    if (card) { selected = card.id; sfx.click(); renderTable(); }
  }
  if (e.key === 'Enter' && selected) humanPlay(selected);
});

// ---------- deterministic screenshot staging (?shot=cover|table|win|loss) ----------
function stageShot(kind) {
  if (kind === 'cover') { stats = { w: 12, l: 7, exact: 31, bids: 95, streak: 3, unlocked: 5, dailyDone: '' }; renderCover(); return; }
  rival = RIVALS[4]; mode = 'campaign';
  state = newMatch(20261218, rival.id, 3);
  if (kind === 'table') {
    // Round 3, trump TIDE, mid-round: both hands open, trick in the
    // middle, BOTH RAISED and your lantern streak burning at ×2.
    // R1 raised exact (streak 1), R2 exact again (streak ×2, +2 banked).
    state.round = 3; state.exactBids = [2, 1];
    state.raisesWon = [1, 0];
    state.streaks = [2, 0]; state.bestStreaks = [2, 1]; state.streakBonusTotal = [2, 0];
    state.totalTricks = [8, 8]; state.tricksWon = [1, 1];
    state.history = [
      { round: 1, trump: 'sun', bids: [3, 4], raises: [true, false], tricks: [3, 4], gained: [13, 9], scores: [13, 9], streaks: [1, 1], streakBonus: [0, 0] },
      { round: 2, trump: 'moon', bids: [4, 2], raises: [false, true], tricks: [4, 3], gained: [11, -1], scores: [24, 8], streaks: [2, 0], streakBonus: [2, 0] },
    ];
    state.scores = [24, 8];
    const C = (suit, rank, kind2 = 'suit') => ({ id: `${suit}-${rank}`, suit, rank, kind: kind2 });
    state.hands = [
      [C('sun', 12), C('moon', 9), C('tide', 11), C('anchor', 1, 'anchor'), C('eclipse', 7, 'eclipse')],
      [C('sun', 7), C('moon', 12), C('tide', 4), C('lantern', 10, 'lantern'), C('tide', 12)],
    ];
    state.bids = [4, 3]; state.raises = [true, true]; state.phase = 'play';
    state.leader = 1; state.turn = 0;
    state.trickTrail = [0, 1];
    state.trick = [null, C('moon', 12)];
    state.hands[1] = state.hands[1].filter((c) => c.id !== 'moon-12');
    expression = 'matchpoint';
    speech = 'Your streak burns. I will snuff it.';
    showScreen('table'); buildScenery(9); renderTable();
    $('forecast').textContent = '☾ RAISED +10 · ✦ STREAK ×2 · need 3 more for EXACT +10 +4';
    $('trick-banner').innerHTML = 'Winning now:<br><span class="big bad">NOCTURNE ☾12</span><br><span style="font-size:21px;color:#c4b5fd">☾ RAISED · EXACT +10</span>';
    return;
  }
  // win / loss end screens with a full five-round ledger
  const won = kind === 'win';
  stats = { w: 12, l: 7, exact: 31, bids: 95, streak: won ? 3 : 0, unlocked: 5, dailyDone: '' };
  state.phase = 'done'; state.winner = won ? 0 : 1;
  state.exactBids = won ? [4, 3] : [2, 3];
  state.raisesWon = won ? [2, 1] : [0, 1];
  state.totalTricks = won ? [19, 16] : [16, 19];
  // Win: exacts in R1+R2 chain ×2 (+2), R4+R5 chain ×2 again (+2) —
  // the raised R5 exact banks 4+10+2. Final 51—30.
  state.history = [
    { round: 1, trump: 'sun', bids: [3, 4], raises: [true, false], tricks: [3, 4], gained: [13, 9], scores: [13, 9], streaks: [1, 1], streakBonus: [0, 0] },
    { round: 2, trump: 'moon', bids: [4, 2], raises: [false, true], tricks: [4, 3], gained: [11, -1], scores: [24, 8], streaks: [2, 0], streakBonus: [2, 0] },
    { round: 3, trump: 'tide', bids: [2, 5], raises: [false, false], tricks: [3, 4], gained: [1, 2], scores: [25, 10], streaks: [0, 0], streakBonus: [0, 0] },
    { round: 4, trump: 'sun', bids: [5, 2], raises: [false, false], tricks: [5, 2], gained: [10, 7], scores: [35, 17], streaks: [1, 1], streakBonus: [0, 0] },
    { round: 5, trump: 'moon', bids: [4, 3], raises: [true, true], tricks: [4, 3], gained: [16, 13], scores: [51, 30], streaks: [2, 2], streakBonus: [2, 2] },
  ];
  state.scores = [51, 30];
  state.streaks = [2, 2]; state.bestStreaks = [2, 2]; state.streakBonusTotal = [4, 2];
  if (!won) {
    // Loss: Nocturne chains R2→R3→R4 exacts (×2 +2, ×3 +4). Final 14—37.
    state.history = [
      { round: 1, trump: 'sun', bids: [4, 2], raises: [true, false], tricks: [3, 4], gained: [-1, 0], scores: [-1, 0], streaks: [0, 0], streakBonus: [0, 0] },
      { round: 2, trump: 'moon', bids: [3, 4], raises: [false, true], tricks: [3, 4], gained: [8, 14], scores: [7, 14], streaks: [1, 1], streakBonus: [0, 0] },
      { round: 3, trump: 'tide', bids: [5, 4], raises: [false, false], tricks: [3, 4], gained: [-1, 11], scores: [6, 25], streaks: [0, 2], streakBonus: [0, 2] },
      { round: 4, trump: 'sun', bids: [2, 5], raises: [false, false], tricks: [2, 5], gained: [7, 14], scores: [13, 39], streaks: [1, 3], streakBonus: [0, 4] },
      { round: 5, trump: 'moon', bids: [4, 1], raises: [true, true], tricks: [5, 2], gained: [1, -2], scores: [14, 37], streaks: [0, 0], streakBonus: [0, 0] },
    ];
    state.scores = [14, 37]; state.exactBids = [2, 3]; state.totalTricks = [16, 19];
    state.streaks = [0, 0]; state.bestStreaks = [1, 3]; state.streakBonusTotal = [0, 6];
  }
  endMatch();
}

if (SHOT) stageShot(SHOT);
else renderCover();
window.__moonledger = { get state() { return state; }, startMatch, humanBid, humanRaise, humanPlay, RIVALS };
