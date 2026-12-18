// SPDX-License-Identifier: MIT
// MOONLEDGER audio — tiny WebAudio synth, no assets. Deal swishes, card
// flips, trick chimes, an exact-bid arpeggio and a low loss tone, plus a
// gentle pentatonic music loop (v2): plucked lantern-bells over a soft
// pad, started on the first user gesture, silenced by the same mute.
// v4: a rising lantern-streak chime, brighter the longer the chain.
let ctx = null;
let muted = false;
export const setMuted = (m) => { muted = m; if (m) stopMusic(); };
export const isMuted = () => muted;

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, dur = 0.18, type = 'sine', gain = 0.16, delay = 0, slide = 0) {
  if (muted) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const osc = c.createOscillator(), g = c.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t); osc.stop(t + dur + 0.05);
}
function noise(dur = 0.09, gain = 0.05, delay = 0) {
  if (muted) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const buf = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination); src.start(t);
}
export const sfx = {
  deal() { for (let i = 0; i < 5; i++) noise(0.07, 0.045, i * 0.06); },
  flip() { noise(0.06, 0.06); tone(660, 0.07, 'triangle', 0.05); },
  play() { noise(0.08, 0.07); tone(220, 0.1, 'triangle', 0.08, 0, -60); },
  trickWin() { tone(880, 0.16, 'sine', 0.14); tone(1318, 0.22, 'sine', 0.12, 0.09); },
  trickLose() { tone(330, 0.2, 'sine', 0.1, 0, -90); },
  anchor() { tone(140, 0.35, 'sawtooth', 0.07, 0, -60); tone(1046, 0.2, 'sine', 0.1, 0.12); },
  bid() { tone(523, 0.12, 'triangle', 0.12); tone(784, 0.16, 'triangle', 0.12, 0.08); },
  raise() { [392, 587, 880, 1174].forEach((f, i) => tone(f, 0.3, 'triangle', 0.15, i * 0.08)); noise(0.12, 0.04, 0.05); },
  exact() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.28, 'sine', 0.14, i * 0.09)); },
  // Lantern streak: one extra bell per chained exact, climbing the scale.
  streak(n = 2) { [784, 880, 1046, 1174, 1318, 1568].slice(0, Math.min(2 + n, 6)).forEach((f, i) => tone(f, 0.34, 'sine', 0.15, i * 0.07)); noise(0.1, 0.03, 0.04); },
  roundEnd() { tone(392, 0.2, 'triangle', 0.1); tone(587, 0.26, 'triangle', 0.1, 0.12); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.4, 'sine', 0.15, i * 0.13)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.38, 'sine', 0.12, i * 0.16)); },
  click() { tone(740, 0.05, 'triangle', 0.06); },
};

// ---- music loop: A-minor pentatonic bells, one bar of pad per 8 steps ----
const BELL = [440, 523.25, 587.33, 659.25, 783.99, 880];
const MELODY = [0, -1, 2, 3, -1, 2, 1, -1, 0, -1, 2, 4, 3, 2, 1, -1,
                5, -1, 4, 3, -1, 2, 3, -1, 2, 1, 0, -1, 1, -1, -1, -1];
const PAD = [[220, 261.63, 329.63], [174.61, 220, 261.63],
             [196, 246.94, 293.66], [220, 261.63, 329.63]];
let musicTimer = null;
let step = 0;
function musicStep() {
  if (muted) return;
  const bar = Math.floor(step / 8) % 4;
  if (step % 8 === 0) for (const f of PAD[bar]) tone(f, 3.9, 'sine', 0.028);
  const note = MELODY[step % MELODY.length];
  if (note >= 0) {
    tone(BELL[note], 0.9, 'sine', 0.055);
    tone(BELL[note] * 2, 0.35, 'sine', 0.014);
  }
  if (step % 4 === 2) tone(110, 0.5, 'triangle', 0.035); // soft heartbeat bass
  step++;
}
export function startMusic() {
  if (muted || musicTimer) return;
  if (!ac()) return;
  musicStep();
  musicTimer = setInterval(musicStep, 470);
}
export function stopMusic() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}
export const musicPlaying = () => musicTimer !== null;
