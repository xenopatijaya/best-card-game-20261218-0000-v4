// SPDX-License-Identifier: MIT
// MOONLEDGER data — the five lantern-keepers you duel, card names, codex.
// v2: every rival talks (speech lines per moment), and the two master
// rivals carry `fallibility` so they play like champions, not calculators.
// v3: Raise the Moon — every rival has a `raiseHunger` (Mira almost never
// doubles her bid; Solenne and Vex live for it) and a raise speech line.
// v4: Lantern Streak — consecutive exact bids pay +2/+4/+6/+8; every rival
// has a `streak` line for when your lanterns start chaining.
export const RIVALS = [
  { id: 'mira', name: 'MIRA', title: 'the Cautious Keeper', difficulty: 1,
    hue: '#7fd4c1', skin: '#f2c9a4', hair: '#2e5e57', robe: '#14532d', accent: '#fbbf24',
    trait: 'Bids low, ducks early, never wastes a trump.',
    quote: 'A lantern kept is a lantern earned.',
    personality: { bidBias: -0.7, aggression: -0.4, exactHunger: 0.9, raiseHunger: 0.05 },
    lines: { bid: 'A small bid. A safe lantern.', raise: 'Raise? Oh, I could never.', trickWin: 'Kept, not taken.', trickLose: 'Hm. That one was yours.',
      exact: 'Exactly as written…', bust: 'One too many. Careful.', matchpoint: 'Last round. Breathe.', streak: 'Your lanterns are chaining…' } },
  { id: 'sol', name: 'SOLENNE', title: 'the Trump Dancer', difficulty: 2,
    hue: '#fbbf24', skin: '#e8a87c', hair: '#7c2d12', robe: '#92400e', accent: '#fde68a',
    trait: 'Leads trump hard and dares you to follow.',
    quote: 'Dance with the sun, or burn politely.',
    personality: { bidBias: 0.3, aggression: 1.4, exactHunger: 0.4, raiseHunger: 0.95 },
    lines: { bid: 'I bid loud. Follow me!', raise: 'RAISE THE MOON! Double!', trickWin: 'The sun leads, darling!', trickLose: 'Ouch — well danced.',
      exact: 'Exact? Show-off!', bust: 'Too greedy, little moth.', matchpoint: 'Final dance — keep up!', streak: 'A streak? Then I dance faster!' } },
  { id: 'vex', name: 'VEX', title: 'the Exact-Bid Hunter', difficulty: 2,
    hue: '#c084fc', skin: '#d9c7f2', hair: '#3b0764', robe: '#4c1d95', accent: '#e9d5ff',
    trait: 'Counts every trick twice. Exact or nothing.',
    quote: 'Three. Exactly three. Watch.',
    personality: { bidBias: 0, aggression: 0.2, exactHunger: 1.6, raiseHunger: 0.85 },
    lines: { bid: 'Counted. Twice. Bid placed.', raise: 'Exact, doubled. Count on it.', trickWin: 'As counted.', trickLose: '…Recounting.',
      exact: 'You counted too?!', bust: 'Off by one. Delicious.', matchpoint: 'One round. No mercy.', streak: 'Two exacts. I counted that too.' } },
  { id: 'brine', name: 'CAPTAIN BRINE', title: 'the Anchor Trickster', difficulty: 3,
    hue: '#38bdf8', skin: '#c98d64', hair: '#0c2d3d', robe: '#075985', accent: '#bae6fd',
    trait: 'Saves the Anchor for the trick you swore was yours.',
    quote: 'Lowest card wins, friend. Mind the tide.',
    personality: { bidBias: 0.2, aggression: 0.7, exactHunger: 1.0, fallibility: 0.44, raiseHunger: 0.6 },
    lines: { bid: 'Bid set. Mind the tide, friend.', raise: 'Double stakes, friend. Sink or swim!', trickWin: 'Lowest wins. Told you.', trickLose: 'Ha! Sunk by my own anchor?',
      exact: 'Exact?! Barnacles!', bust: 'Overbid. The sea provides.', matchpoint: 'Last tide. All hands!', streak: 'A lantern streak! Mind the rocks!' } },
  { id: 'noct', name: 'NOCTURNE', title: 'Champion of Nine Lanterns', difficulty: 3,
    hue: '#f472b6', skin: '#e7d8ff', hair: '#1e1b4b', robe: '#312e81', accent: '#fbcfe8',
    trait: 'Reads open hands like sheet music. Bid perfectly or fall.',
    quote: 'Trump moves. So do I. You should too.',
    personality: { bidBias: 0.1, aggression: 0.9, exactHunger: 1.3, fallibility: 0.5, raiseHunger: 0.55 },
    lines: { bid: 'I have read your hand. Bid.', raise: 'I raise the moon. Match me.', trickWin: 'The ledger agrees with me.', trickLose: '…An interesting page.',
      exact: 'Exact. The moon notices you.', bust: 'One trick too proud.', matchpoint: 'Nine lanterns. One round.', streak: 'Your streak burns. I will snuff it.' } },
];

export const SUIT_NAMES = { sun: 'SUN', moon: 'MOON', tide: 'TIDE', eclipse: 'ECLIPSE', anchor: 'ANCHOR', lantern: 'LANTERN' };

const COURT = { 11: 'Keeper', 12: 'Sovereign' };
export function cardName(card) {
  if (card.kind === 'eclipse') return 'Eclipse · wild 7';
  if (card.kind === 'anchor') return 'Anchor · low wins';
  if (card.kind === 'lantern') return 'Lantern · trump 10';
  const suit = SUIT_NAMES[card.suit];
  return COURT[card.rank] ? `${COURT[card.rank]} of ${suit}` : `${card.rank} of ${suit}`;
}

export const CODEX = [
  { kind: 'eclipse', name: 'ECLIPSE ×2', rule: 'Wild 7. Counts as the led suit — or as trump when you lead it. Always legal to play.' },
  { kind: 'anchor', name: 'ANCHOR ×2', rule: 'Rank 1, and it REVERSES the trick: the lowest rank wins. Always legal. Two Anchors: the leader holds.' },
  { kind: 'lantern', name: 'LANTERN ×2', rule: 'Always trump, rank 10, whichever suit is trump this round. Always legal.' },
  { kind: 'sun', name: 'TRUMP ROTATES', rule: 'Round 1 trump is SUN, then MOON, then TIDE, then SUN again. The banner always tells you.' },
  { kind: 'moon', name: 'EXACT BID', rule: 'Bid the tricks you will win. Exact: +5 bonus. Miss: −2 per trick off. Tricks themselves score 1 each.' },
  { kind: 'moon', name: '☾ RAISE THE MOON', rule: 'After both bids, either duellist may RAISE: a raised exact bid pays +10 instead of +5, but a raised miss costs −4 per trick off instead of −2. Double or nothing on your read of the open hands. Rivals raise by personality — Solenne and Vex love it, Mira almost never.' },
  { kind: 'lantern', name: '✦ LANTERN STREAK', rule: 'Exact bids in consecutive rounds chain a streak: the 2nd exact in a row pays +2 extra, the 3rd +4, the 4th +6, the 5th +8 — raised exacts count. One miss snuffs your streak back to zero. Watch the ✦ STREAK chip.' },
  { kind: 'sun', name: '☾ THE MOON LEDGER', rule: 'Your panel keeps the ledger: every round’s trump, your bid vs tricks won, and the lanterns it paid. The lantern trail above the trick shows who took each trick this round.' },
];

export const HOWTO = [
  { title: '1 · READ BOTH HANDS', body: 'Hands are open — yours and the rival’s. The trump suit rotates every round: SUN → MOON → TIDE. Plan the whole round before you bid.' },
  { title: '2 · BID EXACTLY — RAISE THE MOON, KEEP THE STREAK', body: 'Call how many of the 7 tricks you will win. Exact bid pays +5 lanterns; every trick you miss by costs 2. Then, if your read is sure, RAISE THE MOON: exact pays +10, but a miss costs 4 per trick. And exacts chain: a 2nd exact round in a row pays +2 extra, a 3rd +4 — one miss snuffs the streak. Your rival decides too — watch the ☾ chip. Sometimes losing a trick is the winning move.' },
  { title: '3 · FOLLOW, TRUMP, REVERSE', body: 'Follow the led suit if you can. Trump beats led suit. Eclipse is wild, Lantern is always trump, and an Anchor flips the trick so the lowest card wins.' },
];
