// SPDX-License-Identifier: MIT
// MOONLEDGER engine — pure, DOM-free, deterministic.
// Open-hand trick-taking duel: both hands face up, the trump suit rotates
// every round, and exact bids are where the lanterns are won.
// Deck: Sun/Moon/Tide 1-12 (36) + Eclipse x2 + Anchor x2 + Lantern x2 = 42.
//   Eclipse: wild, rank 7 — counts as the led suit (as trump when led).
//   Lantern: always trump, rank 10, whatever suit is trump this round.
//   Anchor:  rank 1 and REVERSES the trick — the lowest rank wins it.
// Round: 7 cards each, bid 0-7, then 7 tricks (follow suit if you can;
// specials are always legal). Score: 1 per trick, +5 for an exact bid,
// -2 per trick of miss. Five rounds; a tie goes to a sudden lantern trick.
// v2: state.trickTrail records each trick winner this round (the lantern
// trail on the table), and master personalities may carry `fallibility` —
// a humanising chance to play the sharp heuristic instead of the perfect
// rollout, so the two master rivals are hard but beatable. Mirror matches
// (empty personalities) are untouched by fallibility.
// v3: RAISE THE MOON. After both bids are in, each duellist may raise:
// a raised exact bid pays +10 instead of +5, but a raised miss costs
// -4 per trick off instead of -2. Double or nothing on your own read of
// two open hands. The AI raises when its estimate hugs its bid, when its
// personality is hungry, and when the match score says it must gamble.
// v4: LANTERN STREAK. Exact bids in consecutive rounds light a streak:
// the 2nd exact in a row pays +2 extra, the 3rd +4, the 4th +6, the 5th
// +8 (raised exacts count too); any miss resets that duellist's streak
// to 0. One glanceable number that makes round 4 feel different from
// round 1, and the AI bids truer / protects its own streak while chasing
// harder when the opponent's streak is burning.

export const SUITS = ['sun', 'moon', 'tide'];
export const SUIT_GLYPH = { sun: '☀', moon: '☾', tide: '≈', eclipse: '◐', anchor: '⚓', lantern: '✦' };
export const ROUNDS = 5;
export const HAND_SIZE = 7;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 1; rank <= 12; rank++) deck.push({ id: `${suit}-${rank}`, suit, rank, kind: 'suit' });
  for (let i = 1; i <= 2; i++) deck.push({ id: `eclipse-${i}`, suit: 'eclipse', rank: 7, kind: 'eclipse' });
  for (let i = 1; i <= 2; i++) deck.push({ id: `anchor-${i}`, suit: 'anchor', rank: 1, kind: 'anchor' });
  for (let i = 1; i <= 2; i++) deck.push({ id: `lantern-${i}`, suit: 'lantern', rank: 10, kind: 'lantern' });
  return deck;
}

export function shuffledDeck(rng) {
  const deck = buildDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export const trumpForRound = (round) => SUITS[(round - 1) % 3]; // sun -> moon -> tide -> sun...

// The suit a card counts as, given what was led (null when it leads).
export function effectiveSuit(card, ledSuit, trump) {
  if (card.kind === 'eclipse') return ledSuit ?? trump;
  if (card.kind === 'lantern') return trump;
  if (card.kind === 'anchor') return 'anchor';
  return card.suit;
}

// Suit the follower must follow, or null when anything is legal (Anchor led).
export function ledSuitOf(leadCard, trump) {
  if (leadCard.kind === 'anchor') return null;
  return effectiveSuit(leadCard, null, trump);
}

export function legalCards(hand, leadCard, trump) {
  if (!leadCard) return [...hand];
  const led = ledSuitOf(leadCard, trump);
  if (!led) return [...hand];
  const following = hand.filter((c) => c.kind === 'suit' && c.suit === led);
  if (!following.length) return [...hand]; // void in led suit: anything goes
  const specials = hand.filter((c) => c.kind !== 'suit'); // specials are always legal
  return [...following, ...specials];
}

export const isLegal = (hand, card, leadCard, trump) =>
  legalCards(hand, leadCard, trump).some((c) => c.id === card.id);

// 0 = leader wins the trick, 1 = follower wins it.
export function trickWinner(leadCard, followCard, trump) {
  const led = ledSuitOf(leadCard, trump);
  if (leadCard.kind === 'anchor' || followCard.kind === 'anchor') {
    // Reversed trick: lowest rank wins; an Anchor breaks a rank tie;
    // two Anchors go to the leader.
    if (leadCard.rank !== followCard.rank) return leadCard.rank < followCard.rank ? 0 : 1;
    if (leadCard.kind === 'anchor' && followCard.kind !== 'anchor') return 0;
    if (followCard.kind === 'anchor' && leadCard.kind !== 'anchor') return 1;
    return 0;
  }
  const cat = (card) => {
    const eff = effectiveSuit(card, led, trump);
    if (eff === trump) return 2;
    if (eff === led) return 1;
    return 0;
  };
  const a = cat(leadCard), b = cat(followCard);
  if (a !== b) return a > b ? 0 : 1;
  if (leadCard.rank !== followCard.rank) return leadCard.rank > followCard.rank ? 0 : 1;
  return 0; // exact tie (two Eclipses): leader holds
}

export const EXACT_BONUS = 5;        // exact bid, unraised
export const RAISED_EXACT_BONUS = 10; // exact bid after Raise the Moon
export const MISS_COST = 2;           // per trick off, unraised
export const RAISED_MISS_COST = 4;    // per trick off, raised

export function roundScore(tricks, bid, raised = false, streakBonus = 0) {
  if (tricks === bid) return tricks + (raised ? RAISED_EXACT_BONUS : EXACT_BONUS) + streakBonus;
  return tricks - (raised ? RAISED_MISS_COST : MISS_COST) * Math.abs(tricks - bid);
}

// Lantern Streak bonus for reaching `streak` consecutive exact bids:
// streak 1 pays nothing extra, 2 pays +2, 3 pays +4, 4 pays +6, 5 +8.
export const streakBonusFor = (streak) => (streak >= 2 ? 2 * (streak - 1) : 0);
// Bonus the NEXT exact bid would bank given the current streak.
export const nextStreakBonus = (streak) => streakBonusFor(streak + 1);

// ---- match state -----------------------------------------------------------
// players: 0 = you / first, 1 = rival / second. State is plain JSON data so
// it saves and reloads byte-identically.
export function newMatch(seed, rivalId = 'mira', difficulty = 2) {
  const state = {
    seed, rivalId, difficulty,
    round: 1, phase: 'bid', // bid -> raise -> play -> roundEnd -> ... -> done
    scores: [0, 0], exactBids: [0, 0], totalTricks: [0, 0], raisesWon: [0, 0],
    streaks: [0, 0], bestStreaks: [0, 0], streakBonusTotal: [0, 0],
    hands: [[], []], bids: [null, null], raises: [null, null], tricksWon: [0, 0],
    leader: 0, turn: 0, trick: [null, null], lastTrick: null, trickTrail: [],
    history: [], winner: null, sudden: null, rngState: seed >>> 0,
  };
  dealRound(state);
  return state;
}

function nextRandom(state) {
  // mulberry32 carried in state so a saved match resumes identically
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function dealRound(state) {
  const deck = shuffledDeck(() => nextRandom(state));
  const sortHand = (h) => h.sort((a, b) =>
    (SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit)) || a.rank - b.rank || a.id.localeCompare(b.id));
  state.hands = [sortHand(deck.slice(0, HAND_SIZE)), sortHand(deck.slice(HAND_SIZE, HAND_SIZE * 2))];
  state.bids = [null, null];
  state.raises = [null, null];
  state.tricksWon = [0, 0];
  state.trick = [null, null];
  state.lastTrick = null;
  state.trickTrail = [];
  state.leader = (state.round - 1) % 2; // first lead alternates by round
  state.turn = state.leader;
  state.phase = 'bid';
  return state;
}

export const trumpOf = (state) => trumpForRound(state.round);

export function placeBid(state, player, bid) {
  if (state.phase !== 'bid') throw new Error('not bidding');
  if (!Number.isInteger(bid) || bid < 0 || bid > HAND_SIZE) throw new Error('bid out of range');
  state.bids[player] = bid;
  // Both bids in: the Raise the Moon decision comes before the first card.
  if (state.bids[0] !== null && state.bids[1] !== null) state.phase = 'raise';
  return state;
}

// Raise the Moon: true doubles the exact-bid stakes (+10 / -4 per miss),
// false keeps the plain bid (+5 / -2). Each duellist decides once, after
// seeing both bids and both open hands; play starts when both have chosen.
export function placeRaise(state, player, raise) {
  if (state.phase !== 'raise') throw new Error('not raising');
  if (state.raises[player] !== null) throw new Error('raise already decided');
  state.raises[player] = !!raise;
  if (state.raises[0] !== null && state.raises[1] !== null) state.phase = 'play';
  return state;
}

export function playCard(state, player, cardId) {
  if (state.phase !== 'play') throw new Error('not playing');
  if (state.turn !== player) throw new Error('not your turn');
  const hand = state.hands[player];
  const idx = hand.findIndex((c) => c.id === cardId);
  if (idx < 0) throw new Error('card not in hand');
  const leadCard = state.trick[state.leader];
  if (player !== state.leader && !isLegal(hand, hand[idx], leadCard, trumpOf(state)))
    throw new Error('must follow suit');
  const [card] = hand.splice(idx, 1);
  state.trick[player] = card;
  if (player === state.leader) {
    state.turn = 1 - player;
    return { state, trickDone: false };
  }
  const w = trickWinner(state.trick[state.leader], card, trumpOf(state));
  const winner = w === 0 ? state.leader : player;
  state.tricksWon[winner]++;
  state.totalTricks[winner]++;
  (state.trickTrail ??= []).push(winner);
  state.lastTrick = { cards: [...state.trick], winner, leader: state.leader };
  state.trick = [null, null];
  state.leader = winner;
  state.turn = winner;
  if (state.hands[0].length === 0) finishRound(state);
  return { state, trickDone: true, winner };
}

export function finishRound(state) {
  // Lantern Streak first: an exact bid extends the streak (raised exacts
  // count), a miss resets it to 0, and the streak bonus joins the score.
  state.streaks ??= [0, 0];
  state.bestStreaks ??= [0, 0];
  state.streakBonusTotal ??= [0, 0];
  const streakBonus = [0, 1].map((p) =>
    state.tricksWon[p] === state.bids[p] ? nextStreakBonus(state.streaks[p]) : 0);
  const gained = [0, 1].map((p) =>
    roundScore(state.tricksWon[p], state.bids[p], state.raises?.[p] === true, streakBonus[p]));
  for (const p of [0, 1]) {
    state.scores[p] += gained[p];
    if (state.tricksWon[p] === state.bids[p]) {
      state.exactBids[p]++;
      state.streaks[p]++;
      state.bestStreaks[p] = Math.max(state.bestStreaks[p], state.streaks[p]);
      state.streakBonusTotal[p] += streakBonus[p];
      if (state.raises?.[p]) (state.raisesWon ??= [0, 0])[p]++;
    } else {
      state.streaks[p] = 0; // a miss snuffs the lantern streak
    }
  }
  state.history.push({
    round: state.round, trump: trumpOf(state), bids: [...state.bids],
    raises: [state.raises?.[0] === true, state.raises?.[1] === true],
    tricks: [...state.tricksWon], gained, scores: [...state.scores],
    streaks: [...state.streaks], streakBonus,
  });
  if (state.round < ROUNDS) { state.phase = 'roundEnd'; return state; }
  if (state.scores[0] !== state.scores[1]) {
    state.winner = state.scores[0] > state.scores[1] ? 0 : 1;
    state.phase = 'done';
    return state;
  }
  // Sudden lantern: one card each off a fresh shuffle, trump keeps rotating.
  const deck = shuffledDeck(() => nextRandom(state));
  const trump = trumpForRound(ROUNDS + 1);
  const cards = [deck[0], deck[1]];
  const w = trickWinner(cards[0], cards[1], trump);
  state.sudden = { cards, trump, winner: w };
  state.winner = w;
  state.scores[w] += 1;
  state.phase = 'done';
  return state;
}

export function nextRound(state) {
  if (state.phase !== 'roundEnd') throw new Error('round not over');
  state.round++;
  return dealRound(state);
}

export const serializeMatch = (state) => JSON.stringify(state);
export const deserializeMatch = (text) => JSON.parse(text);

// ---- AI --------------------------------------------------------------------
// Open hands, so the AI reads your cards too — and you can read its bid.
// estimateTricks: cheap perfect-information heuristic per card vs the
// opposing hand (masters, trump length, specials, void suits).
export function estimateTricks(hand, oppHand, trump) {
  let est = 0;
  for (const card of hand) {
    if (card.kind === 'anchor') { est += 0.92; continue; }
    if (card.kind === 'lantern') { est += 0.88; continue; }
    if (card.kind === 'eclipse') { est += 0.55; continue; }
    const higherSame = oppHand.filter((c) => c.kind === 'suit' && c.suit === card.suit && c.rank > card.rank).length;
    const oppTrump = oppHand.filter((c) => effectiveSuit(c, null, trump) === trump && c.kind !== 'anchor').length;
    if (card.suit === trump) est += Math.max(0.12, 0.95 - higherSame * 0.22);
    else if (higherSame === 0) est += oppTrump > 0 ? 0.62 : 0.9; // master, but can be trumped
    else est += Math.max(0.03, 0.5 - higherSame * 0.16 - oppTrump * 0.05);
  }
  // void suits let low trumps score
  for (const suit of SUITS) {
    if (suit !== trump && !hand.some((c) => c.kind === 'suit' && c.suit === suit)
        && hand.some((c) => c.kind === 'suit' && c.suit === trump)) est += 0.35;
  }
  return Math.min(HAND_SIZE, est);
}

// personality: {bidBias, aggression, exactHunger, fallibility}
// fallibility (master rivals only): widens bid noise and sometimes swaps
// the perfect rollout for the sharp heuristic — a champion with a pulse.
export function aiBid(state, player, personality = {}, rng = Math.random) {
  const est = estimateTricks(state.hands[player], state.hands[1 - player], trumpOf(state));
  const skill = state.difficulty ?? 2;
  const base = skill === 1 ? 3.6 : skill === 2 ? 1.1 : 0.35;
  // Lantern Streak awareness: a burning streak makes exactness worth
  // more, so the AI bids truer — bias and noise both shrink toward the
  // honest estimate. Facing a hot opponent streak, it bids a touch
  // bolder to keep pace. Simple, deterministic given the rng stream.
  const ownStreak = state.streaks?.[player] ?? 0;
  const oppStreak = state.streaks?.[1 - player] ?? 0;
  const protect = ownStreak >= 1 ? Math.max(0.45, 1 - 0.22 * ownStreak) : 1;
  const noise = (rng() - 0.5) * (base + (personality.fallibility ?? 0) * 2.4) * protect;
  const chase = oppStreak >= 2 ? 0.18 : 0;
  const raw = est + ((personality.bidBias ?? 0) + chase) * protect + noise;
  return Math.max(0, Math.min(HAND_SIZE, Math.round(raw)));
}

// Raise the Moon decision. Confidence = how tightly the open-hand estimate
// hugs the bid just placed; appetite comes from personality.raiseHunger;
// the match score pushes a trailing duellist to gamble late and lets a
// leader protect a cushion. Casuals raise on vibes, masters on arithmetic:
// expected gain of raising = 5*P(exact) - 2*E|miss|, approximated from the
// estimate gap. Deterministic given the rng stream.
export function aiRaise(state, player, personality = {}, rng = Math.random) {
  const est = estimateTricks(state.hands[player], state.hands[1 - player], trumpOf(state));
  const gap = Math.abs(est - state.bids[player]);
  const skill = state.difficulty ?? 2;
  const hunger = personality.raiseHunger ?? 0.45;
  const behind = state.scores[1 - player] - state.scores[player]; // >0 = trailing
  const late = state.round >= 4 ? 1 : state.round === 3 ? 0.5 : 0;
  // P(exact) falls off with the estimate gap; masters read it tighter.
  const spread = skill === 1 ? 1.5 : skill === 2 ? 1.05 : 0.8;
  const pExact = Math.exp(-(gap * gap) / (2 * spread * spread)) * (skill === 1 ? 0.34 : skill === 2 ? 0.46 : 0.56);
  const ev = 5 * pExact - 2 * (0.55 + gap * 0.8) * (1 - pExact);
  let appetite = ev + (hunger - 0.45) * 2.2 + late * Math.max(-1.2, Math.min(1.6, behind * 0.14));
  // Streak stakes: raising does not grow the streak bonus, so a duellist
  // protecting a burning streak raises a little less; one staring at the
  // opponent's streak gambles a little more to close the gap.
  const ownStreak = state.streaks?.[player] ?? 0;
  const oppStreak = state.streaks?.[1 - player] ?? 0;
  if (ownStreak >= 1) appetite -= 0.16 * Math.min(ownStreak, 3);
  if (oppStreak >= 2) appetite += 0.14 * Math.min(oppStreak, 3);
  if (skill === 1) appetite += (rng() - 0.42) * 2.6;        // casual: coin-flip bravado
  else appetite += (rng() - 0.5) * (skill === 2 ? 0.9 : 0.35);
  // A raise must be an event, not a habit: only a tight read (or a hungry
  // personality, or a late deficit) clears the bar.
  return appetite > 1.05;
}

function cardValue(card, trump) {
  if (card.kind === 'anchor') return 13;
  if (card.kind === 'lantern') return 12.5;
  if (card.kind === 'eclipse') return 8;
  return card.rank + (card.suit === trump ? 6 : 0);
}

// Choose a card: win as cheaply as possible when tricks are wanted, duck
// when the bid is already made / exactness demands losing, shed dead cards.
function heuristicPlay(state, player, personality = {}, rng = Math.random, noiseScale = null) {
  const trump = trumpOf(state);
  const hand = state.hands[player];
  const leadCard = state.trick[state.leader];
  const legal = legalCards(hand, player === state.leader ? null : leadCard, trump);
  const skill = state.difficulty ?? 2;
  const need = state.bids[player] - state.tricksWon[player]; // tricks still wanted
  const tricksLeft = hand.length;
  const mustWinAll = need >= tricksLeft;
  const mustLoseAll = need <= 0;
  // A live lantern streak raises the price of exactness this round.
  const streakHeat = 1 + 0.22 * Math.min(state.streaks?.[player] ?? 0, 3);
  const exactHunger = (personality.exactHunger ?? 0.7) * streakHeat;

  const scored = legal.map((card) => {
    let score = -cardValue(card, trump) * 0.06; // prefer spending cheap cards
    if (player !== state.leader) {
      const wins = trickWinner(leadCard, card, trump) === 1;
      if (mustWinAll) score += wins ? 10 - cardValue(card, trump) * 0.2 : -10;
      else if (mustLoseAll) score += wins ? -10 * exactHunger : 4 + cardValue(card, trump) * 0.15;
      else score += wins ? 3.2 - cardValue(card, trump) * 0.22 : cardValue(card, trump) * 0.1;
      if (card.kind === 'anchor' && !mustWinAll && need > 1) score -= 1.5; // save the reversal
    } else {
      // Leading: probe with masters when hunting, lead low from length to
      // duck, never waste an Anchor lead unless it must win.
      const opp = state.hands[1 - player];
      const isMaster = card.kind === 'suit' && !opp.some((c) =>
        (c.kind === 'suit' && c.suit === card.suit && c.rank > card.rank) || c.kind === 'anchor');
      if (mustLoseAll) score += cardValue(card, trump) * 0.25; // lead high, let them take it... reversed below
      if (mustLoseAll && card.kind === 'suit' && card.suit !== trump) score += 2;
      if (!mustLoseAll && isMaster) score += 3.4;
      if (!mustLoseAll && card.kind === 'suit' && card.suit === trump && card.rank >= 10) score += 2.2;
      if (card.kind === 'anchor') score += mustWinAll ? 6 : -4;
      if (card.kind === 'lantern') score += mustWinAll ? 5 : 0.4;
      if (card.kind === 'eclipse') score += 0.8;
      score += (personality.aggression ?? 0) * (card.suit === trump ? 1.2 : 0);
    }
    const noise = noiseScale ?? (skill === 1 ? 13 : skill === 2 ? 1.6 : 0.25);
    score += (rng() - 0.5) * noise;
    return { card, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].card;
}

// One full AI-vs-AI match; returns the finished state. Used by bot gates.
export function botMatch(seed, difficultyA = 2, difficultyB = 2, persA = {}, persB = {}) {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const state = newMatch(seed, 'bot', difficultyA);
  let guard = 0;
  while (state.phase !== 'done') {
    if (++guard > 500) throw new Error('softlock');
    if (state.phase === 'bid') {
      state.difficulty = difficultyA;
      placeBid(state, 0, aiBid(state, 0, persA, rng));
      state.difficulty = difficultyB;
      placeBid(state, 1, aiBid(state, 1, persB, rng));
    } else if (state.phase === 'raise') {
      state.difficulty = difficultyA;
      placeRaise(state, 0, aiRaise(state, 0, persA, rng));
      state.difficulty = difficultyB;
      placeRaise(state, 1, aiRaise(state, 1, persB, rng));
    } else if (state.phase === 'play') {
      const p = state.turn;
      state.difficulty = p === 0 ? difficultyA : difficultyB;
      const card = aiPlay(state, p, p === 0 ? persA : persB, rng);
      playCard(state, p, card.id);
    } else if (state.phase === 'roundEnd') nextRound(state);
    else throw new Error(`bad phase ${state.phase}`);
  }
  return state;
}

// Master play: open hands mean the rest of the round can be simulated.
// For every legal card, clone the state, play it, then roll the round out
// with both sides on the heuristic and keep the card whose final round
// score (exact-bid bonus included) is best. Deterministic, no wall clock.
function rolloutRoundScore(state, player, personality) {
  const sim = JSON.parse(JSON.stringify(state));
  const rng = mulberry32(0x51ab);
  let guard = 0;
  while (sim.phase === 'play' && sim.hands[0].length + (sim.trick[0] || sim.trick[1] ? 1 : 0) > 0) {
    if (++guard > 40) break;
    const p = sim.turn;
    const card = heuristicPlay(sim, p, p === player ? personality : {}, rng, 0.001);
    playCard(sim, p, card.id);
  }
  const last = sim.history[sim.history.length - 1];
  if (last && last.round === state.round)
    return last.gained[player] - last.gained[1 - player]; // streak bonus included
  const prospective = (p) => roundScore(sim.tricksWon[p], sim.bids[p], sim.raises?.[p] === true,
    sim.tricksWon[p] === sim.bids[p] ? nextStreakBonus(sim.streaks?.[p] ?? 0) : 0);
  return prospective(player) - prospective(1 - player);
}

export function aiPlay(state, player, personality = {}, rng = Math.random) {
  const skill = state.difficulty ?? 2;
  if (skill === 1 && rng() < 0.3) {
    const legal = legalCards(state.hands[player],
      player === state.leader ? null : state.trick[state.leader], trumpOf(state));
    return legal[Math.floor(rng() * legal.length)];
  }
  if (skill < 3) return heuristicPlay(state, player, personality, rng);
  // Humanising slip: a fallible master sometimes trusts instinct (the
  // sharp heuristic with real noise) instead of simulating the round.
  if ((personality.fallibility ?? 0) > 0 && rng() < personality.fallibility)
    return heuristicPlay(state, player, personality, rng, 2.2);
  const legal = legalCards(state.hands[player],
    player === state.leader ? null : state.trick[state.leader], trumpOf(state));
  let best = null, bestScore = -Infinity;
  for (const card of legal) {
    const sim = JSON.parse(JSON.stringify(state));
    playCard(sim, player, card.id);
    const score = rolloutRoundScore(sim, player, personality)
      + (rng() - 0.5) * 0.01;
    if (score > bestScore) { bestScore = score; best = card; }
  }
  return best;
}
