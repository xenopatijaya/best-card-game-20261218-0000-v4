// MOONLEDGER engine tests — run: node tests/engine.test.mjs
import assert from 'node:assert';
import {
  buildDeck, trumpForRound, legalCards, trickWinner, roundScore,
  newMatch, placeBid, placeRaise, playCard, nextRound, botMatch, aiRaise, aiBid,
  serializeMatch, deserializeMatch, estimateTricks, mulberry32,
  streakBonusFor, nextStreakBonus, finishRound,
} from '../game/src/engine.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log(`ok ${n} - ${name}`); };
const C = (suit, rank, kind = 'suit') => ({ id: `${suit}-${rank}-${kind}`, suit, rank, kind });

ok('deck is 42 unique cards', () => {
  const d = buildDeck();
  assert.equal(d.length, 42);
  assert.equal(new Set(d.map((c) => c.id)).size, 42);
  assert.equal(d.filter((c) => c.kind !== 'suit').length, 6);
});
ok('trump rotates sun-moon-tide', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(trumpForRound), ['sun', 'moon', 'tide', 'sun', 'moon']);
});
ok('follow suit enforced, specials always legal', () => {
  const hand = [C('sun', 3), C('moon', 12), C('eclipse', 7, 'eclipse'), C('anchor', 1, 'anchor')];
  const legal = legalCards(hand, C('sun', 9), 'tide').map((c) => c.suit);
  assert.deepEqual(legal.sort(), ['anchor', 'eclipse', 'sun']);
  const voidHand = [C('moon', 12), C('tide', 2)];
  assert.equal(legalCards(voidHand, C('sun', 9), 'tide').length, 2);
});
ok('trump beats led, higher led beats lower', () => {
  assert.equal(trickWinner(C('moon', 12), C('sun', 2), 'sun'), 1);
  assert.equal(trickWinner(C('moon', 12), C('moon', 11), 'sun'), 0);
  assert.equal(trickWinner(C('moon', 5), C('tide', 12), 'sun'), 0); // off-suit never wins
});
ok('eclipse wild: led suit as follower, trump as leader', () => {
  assert.equal(trickWinner(C('moon', 6), C('eclipse', 7, 'eclipse'), 'sun'), 1); // counts moon 7 > 6
  assert.equal(trickWinner(C('moon', 12), C('eclipse', 7, 'eclipse'), 'sun'), 0);
  assert.equal(trickWinner(C('eclipse', 7, 'eclipse'), C('moon', 12), 'sun'), 0); // led eclipse = trump
});
ok('lantern always trump 10', () => {
  assert.equal(trickWinner(C('moon', 12), C('lantern', 10, 'lantern'), 'tide'), 1);
  assert.equal(trickWinner(C('lantern', 10, 'lantern'), C('tide', 12), 'tide'), 1); // trump 12 beats lantern 10
  assert.equal(trickWinner(C('lantern', 10, 'lantern'), C('tide', 9), 'tide'), 0);
});
ok('anchor reverses: lowest rank wins', () => {
  assert.equal(trickWinner(C('sun', 12), C('anchor', 1, 'anchor'), 'sun'), 1);
  assert.equal(trickWinner(C('anchor', 1, 'anchor'), C('tide', 2), 'sun'), 0);
  assert.equal(trickWinner(C('anchor', 1, 'anchor'), C('tide', 1), 'sun'), 0); // anchor breaks tie
  assert.equal(trickWinner(C('tide', 1), C('anchor', 1, 'anchor'), 'sun'), 1);
  assert.equal(trickWinner(C('anchor', 1, 'anchor'), C('anchor', 1, 'anchor'), 'sun'), 0);
});
ok('bid scoring exact and miss', () => {
  assert.equal(roundScore(3, 3), 8);
  assert.equal(roundScore(0, 0), 5);
  assert.equal(roundScore(5, 3), 1);
  assert.equal(roundScore(1, 4), -5);
});
ok('full bot match completes, winner set, 5 rounds of history', () => {
  const s = botMatch(12345, 2, 2);
  assert.equal(s.phase, 'done');
  assert.ok(s.winner === 0 || s.winner === 1);
  assert.equal(s.history.length, 5);
  assert.equal(s.totalTricks[0] + s.totalTricks[1], 35);
});
ok('seed determinism: same seed, same match byte for byte', () => {
  assert.equal(serializeMatch(botMatch(777, 3, 3)), serializeMatch(botMatch(777, 3, 3)));
});
ok('save/load roundtrip byte-identical mid-match', () => {
  const s = newMatch(42, 'vex', 2);
  placeBid(s, 0, 3); placeBid(s, 1, 4);
  placeRaise(s, 0, true); placeRaise(s, 1, false);
  playCard(s, s.turn, s.hands[s.turn][0].id);
  const text = serializeMatch(s);
  assert.equal(serializeMatch(deserializeMatch(text)), text);
});
ok('illegal plays throw', () => {
  const s = newMatch(9, 'mira', 1);
  assert.throws(() => playCard(s, 0, s.hands[0][0].id)); // still bidding
  placeBid(s, 0, 2); placeBid(s, 1, 2);
  assert.throws(() => playCard(s, 0, s.hands[0][0].id)); // raise decision first
  placeRaise(s, 0, false); placeRaise(s, 1, true);
  assert.throws(() => playCard(s, 1 - s.turn, s.hands[1 - s.turn][0].id));
  assert.throws(() => placeBid(s, 0, 9));
});
ok('estimateTricks sane bounds', () => {
  const strong = [C('sun', 12), C('sun', 11), C('anchor', 1, 'anchor'), C('lantern', 10, 'lantern'), C('moon', 12), C('tide', 12), C('eclipse', 7, 'eclipse')];
  const weak = [C('sun', 1), C('sun', 2), C('moon', 1), C('moon', 2), C('tide', 1), C('tide', 2), C('tide', 3)];
  assert.ok(estimateTricks(strong, weak, 'sun') > 4);
  assert.ok(estimateTricks(weak, strong, 'sun') < 2.5);
});
ok('tie after 5 rounds goes to sudden lantern', () => {
  // hunt a seed that ties on score before sudden (scores differ by the +1)
  let found = null;
  for (let seed = 1; seed < 4000 && !found; seed++) {
    const s = botMatch(seed, 2, 2);
    if (s.sudden) found = s;
  }
  assert.ok(found, 'expected a sudden-lantern match within 4000 seeds');
  assert.equal(Math.abs(found.scores[0] - found.scores[1]), 1);
  assert.equal(found.winner, found.sudden.winner);
});
ok('v2 trick trail records every trick winner, resets each round', () => {
  const s = newMatch(314, 'noct', 3);
  placeBid(s, 0, 3); placeBid(s, 1, 4);
  placeRaise(s, 0, false); placeRaise(s, 1, false);
  while (s.phase === 'play') playCard(s, s.turn, s.hands[s.turn][0].id);
  assert.equal(s.trickTrail.length, 7);
  assert.equal(s.trickTrail.filter((w) => w === 0).length, s.history[0].tricks[0]);
  nextRound(s);
  assert.deepEqual(s.trickTrail, []);
});
ok('v2 fallible master still completes matches deterministically', () => {
  const pers = { fallibility: 0.44, exactHunger: 1.3 };
  const a = botMatch(2026, 2, 3, {}, pers);
  const b = botMatch(2026, 2, 3, {}, pers);
  assert.equal(a.phase, 'done');
  assert.equal(serializeMatch(a), serializeMatch(b));
});
ok('v3 raise scoring: exact +10, miss -4 per trick', () => {
  assert.equal(roundScore(3, 3, true), 13);   // raised exact
  assert.equal(roundScore(0, 0, true), 10);
  assert.equal(roundScore(5, 3, true), -3);   // raised miss by 2
  assert.equal(roundScore(1, 4, true), -11);  // raised miss by 3
  assert.equal(roundScore(3, 3, false), 8);   // plain unchanged
  assert.equal(roundScore(5, 3, false), 1);
});
ok('v3 raise phase gates play and records history + raisesWon', () => {
  const s = newMatch(99, 'vex', 2);
  assert.throws(() => placeRaise(s, 0, true)); // still bidding
  placeBid(s, 0, 3); placeBid(s, 1, 4);
  assert.equal(s.phase, 'raise');
  placeRaise(s, 1, true);
  assert.equal(s.phase, 'raise'); // waiting on player 0
  assert.throws(() => placeRaise(s, 1, false)); // decided once only
  placeRaise(s, 0, true);
  assert.equal(s.phase, 'play');
  while (s.phase === 'play') {
    const lead = s.trick[s.leader];
    const legal = legalCards(s.hands[s.turn], s.turn === s.leader ? null : lead,
      ['sun', 'moon', 'tide'][(s.round - 1) % 3]);
    playCard(s, s.turn, legal[0].id);
  }
  assert.deepEqual(s.history[0].raises, [true, true]);
  assert.equal(s.history[0].gained[0],
    roundScore(s.history[0].tricks[0], 3, true));
});
ok('v3 aiRaise deterministic + personality and deficit aware', () => {
  const mk = () => { const s = newMatch(4242, 'sol', 2); placeBid(s, 0, 3); placeBid(s, 1, 3); return s; };
  const a = aiRaise(mk(), 1, { raiseHunger: 0.95 }, mulberry32(7));
  const b = aiRaise(mk(), 1, { raiseHunger: 0.95 }, mulberry32(7));
  assert.equal(a, b);
  // over many seeds a hungry rival raises far more than a cautious one
  let hungry = 0, cautious = 0;
  for (let i = 0; i < 200; i++) {
    if (aiRaise(mk(), 1, { raiseHunger: 0.95 }, mulberry32(i))) hungry++;
    if (aiRaise(mk(), 1, { raiseHunger: 0.05 }, mulberry32(i))) cautious++;
  }
  assert.ok(hungry > cautious + 40, `hungry ${hungry} vs cautious ${cautious}`);
  // trailing late raises more than leading late, same hand/personality
  let behind = 0, ahead = 0;
  for (let i = 0; i < 200; i++) {
    const s1 = mk(); s1.round = 5; s1.scores = [30, 10];
    const s2 = mk(); s2.round = 5; s2.scores = [10, 30];
    if (aiRaise(s1, 1, { raiseHunger: 0.45 }, mulberry32(i))) behind++;
    if (aiRaise(s2, 1, { raiseHunger: 0.45 }, mulberry32(i))) ahead++;
  }
  assert.ok(behind > ahead, `behind ${behind} vs ahead ${ahead}`);
});
ok('v3 save/load roundtrip mid-raise byte-identical', () => {
  const s = newMatch(1234, 'noct', 3);
  placeBid(s, 0, 4); placeBid(s, 1, 3);
  placeRaise(s, 1, true); // rival committed, player still deciding
  const text = serializeMatch(s);
  const back = deserializeMatch(text);
  assert.equal(serializeMatch(back), text);
  assert.equal(back.phase, 'raise');
  assert.deepEqual(back.raises, [null, true]);
  placeRaise(back, 0, true);
  assert.equal(back.phase, 'play');
});
ok('v4 streak bonus ladder: x1 +0, x2 +2, x3 +4, x4 +6, x5 +8', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(streakBonusFor), [0, 0, 2, 4, 6, 8]);
  assert.deepEqual([0, 1, 2, 3, 4].map(nextStreakBonus), [0, 2, 4, 6, 8]);
  assert.equal(roundScore(3, 3, false, 2), 10);  // exact + streak
  assert.equal(roundScore(3, 3, true, 4), 17);   // raised exact + streak
  assert.equal(roundScore(5, 3, true, 4), -3);   // miss: no streak bonus
});
ok('v4 streak chains on exact, raised exact counts, miss resets to 0', () => {
  const s = newMatch(555, 'vex', 2);
  const finish = (tricks, bids, raises) => {
    s.tricksWon = [...tricks]; s.bids = [...bids]; s.raises = [...raises];
    s.phase = 'play'; finishRound(s);
    if (s.phase === 'roundEnd') { s.round++; s.phase = 'bid'; }
  };
  finish([3, 4], [3, 4], [true, false]);   // both exact, you raised
  assert.deepEqual(s.streaks, [1, 1]);
  assert.deepEqual(s.history[0].gained, [13, 9]);
  assert.deepEqual(s.history[0].streakBonus, [0, 0]);
  finish([4, 3], [4, 2], [false, true]);   // you exact again (x2 +2), rival raised miss
  assert.deepEqual(s.streaks, [2, 0]);
  assert.deepEqual(s.history[1].gained, [11, -1]);
  assert.deepEqual(s.history[1].streakBonus, [2, 0]);
  assert.deepEqual(s.bestStreaks, [2, 1]);
  finish([2, 5], [2, 5], [true, true]);    // both raised exact: you x3 +4, rival x1
  assert.deepEqual(s.streaks, [3, 1]);
  assert.deepEqual(s.history[2].gained, [16, 15]);
  assert.deepEqual(s.history[2].streakBonus, [4, 0]);
  finish([5, 2], [3, 2], [false, false]);  // you miss -> reset; rival exact x2 +2
  assert.deepEqual(s.streaks, [0, 2]);
  assert.deepEqual(s.history[3].gained, [1, 9]);
  assert.deepEqual(s.streakBonusTotal, [6, 2]);
  assert.deepEqual(s.scores, [41, 32]);
});
ok('v4 save/load roundtrip with live streak byte-identical', () => {
  const s = newMatch(777, 'noct', 3);
  s.streaks = [2, 1]; s.bestStreaks = [2, 1]; s.streakBonusTotal = [2, 0];
  placeBid(s, 0, 4); placeBid(s, 1, 3);
  placeRaise(s, 0, true); placeRaise(s, 1, true);
  playCard(s, s.turn, s.hands[s.turn][0].id);
  const text = serializeMatch(s);
  const back = deserializeMatch(text);
  assert.equal(serializeMatch(back), text);
  assert.deepEqual(back.streaks, [2, 1]);
  assert.deepEqual(back.bestStreaks, [2, 1]);
});
ok('v4 AI streak awareness: hot streak bids truer, protects raise', () => {
  const mk = (streaks, seed) => {
    const s = newMatch(seed, 'sol', 2);
    s.streaks = streaks;
    const est = Math.round(estimateTricks(s.hands[1], s.hands[0], 'sun'));
    placeBid(s, 0, 3); placeBid(s, 1, est); // tight read: raise is live
    return s;
  };
  // over many hands a burning own streak raises less often (protect it)
  let hot = 0, cold = 0, chase = 0;
  for (let i = 0; i < 300; i++) {
    const seed = 9000 + i * 13;
    if (aiRaise(mk([0, 3], seed), 1, { raiseHunger: 0.45 }, mulberry32(i))) hot++;
    if (aiRaise(mk([0, 0], seed), 1, { raiseHunger: 0.45 }, mulberry32(i))) cold++;
    if (aiRaise(mk([3, 0], seed), 1, { raiseHunger: 0.45 }, mulberry32(i))) chase++;
  }
  assert.ok(hot < cold, `own-streak raises ${hot} vs cold ${cold}`);
  // facing a hot opponent streak, raise appetite grows
  assert.ok(chase > cold, `chasing raises ${chase} vs cold ${cold}`);
  // bidding with a streak stays in range and deterministic
  const s1 = newMatch(99, 'vex', 2); s1.streaks = [2, 0];
  const s2 = newMatch(99, 'vex', 2); s2.streaks = [2, 0];
  assert.equal(aiBid(s1, 0, {}, mulberry32(5)), aiBid(s2, 0, {}, mulberry32(5)));
  assert.ok(aiBid(s1, 0, {}, mulberry32(5)) >= 0);
});
console.log(`\n${n}/${n} engine tests passed`);
