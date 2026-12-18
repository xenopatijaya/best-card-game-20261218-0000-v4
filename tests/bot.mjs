// MOONLEDGER bot gate — mirror balance + skill ladder + lantern-streak
// stats (v4). Run: node tests/bot.mjs
import { botMatch } from '../game/src/engine.js';
import { RIVALS } from '../game/src/data.js';

function run(label, matches, fn) {
  let firstWins = 0, exact = [0, 0], margins = 0, raises = [0, 0];
  let streakBonus = [0, 0], bestStreak = [0, 0], streakMatches = 0;
  const t0 = Date.now();
  for (let i = 0; i < matches; i++) {
    const s = fn(i);
    if (s.winner === 0) firstWins++;
    exact[0] += s.exactBids[0]; exact[1] += s.exactBids[1];
    for (const h of s.history) { if (h.raises[0]) raises[0]++; if (h.raises[1]) raises[1]++; }
    streakBonus[0] += s.streakBonusTotal[0]; streakBonus[1] += s.streakBonusTotal[1];
    bestStreak[0] += s.bestStreaks[0]; bestStreak[1] += s.bestStreaks[1];
    if (s.bestStreaks[0] >= 2 || s.bestStreaks[1] >= 2) streakMatches++;
    margins += Math.abs(s.scores[0] - s.scores[1]);
  }
  console.log(`${label}: ${matches} matches, first-player win ${(100 * firstWins / matches).toFixed(1)}%, ` +
    `exact bids/match ${(exact[0] / matches).toFixed(2)} vs ${(exact[1] / matches).toFixed(2)}, ` +
    `raises/match ${(raises[0] / matches).toFixed(2)} vs ${(raises[1] / matches).toFixed(2)}, ` +
    `streak bonus/match ${(streakBonus[0] / matches).toFixed(2)} vs ${(streakBonus[1] / matches).toFixed(2)}, ` +
    `best streak ${(bestStreak[0] / matches).toFixed(2)} vs ${(bestStreak[1] / matches).toFixed(2)}, ` +
    `x2+ streak in ${(100 * streakMatches / matches).toFixed(0)}% of matches, ` +
    `avg margin ${(margins / matches).toFixed(1)}, ${Date.now() - t0}ms, 0 crashes`);
  return firstWins / matches;
}

const mirror = run('mirror sharp-vs-sharp (d2)', 600, (i) => botMatch(100000 + i * 37, 2, 2));
const mirrorMaster = run('mirror master-vs-master (d3)', 400, (i) => botMatch(200000 + i * 53, 3, 3));
const strong = run('master (d3) vs casual (d1)', 400, (i) => botMatch(300000 + i * 29, 3, 1));
const weakFirst = run('casual (d1) vs master (d3)', 400, (i) => botMatch(400000 + i * 29, 1, 3));
for (const r of RIVALS) {
  run(`sharp player vs ${r.name} (d${r.difficulty})`, 200,
    (i) => botMatch(500000 + i * 41, 2, r.difficulty, {}, r.personality));
}
const gates = [
  ['mirror d2 first-player 40-60%', mirror >= 0.40 && mirror <= 0.60],
  ['mirror d3 first-player 40-60%', mirrorMaster >= 0.40 && mirrorMaster <= 0.60],
  ['strong beats weak >60%', strong > 0.60],
  ['weak loses to strong (first <40%)', weakFirst < 0.40],
];
let fail = 0;
for (const [name, pass] of gates) { console.log(`${pass ? 'PASS' : 'FAIL'} ${name}`); if (!pass) fail++; }
process.exit(fail ? 1 : 0);
