/**
 * Table sounds, made on the fly with the Web Audio API (no sound files to
 * load). Off until the player switches them on; the browser only allows
 * audio after a tap or key press anyway.
 */
import type { GameEvent } from '../engine';

const KEY = 'holdem.sound';
let ctx: AudioContext | null = null;

export const getSoundOn = () => localStorage.getItem(KEY) === '1';
export const setSoundOn = (on: boolean) => localStorage.setItem(KEY, on ? '1' : '0');

/** Loud alerts (your turn online) play unless sound was switched off on purpose. */
let forcing = false;

function audio(): AudioContext | null {
  if (!getSoundOn() && !(forcing && localStorage.getItem(KEY) !== '0')) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** A short tone with a quick fade. */
function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.12) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** A burst of filtered noise: card snaps, swishes, knocks. */
function noise(start: number, dur: number, freq: number, gain = 0.15) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

export const sounds = {
  chips: () => {
    for (let i = 0; i < 3; i++) tone(2400 + i * 380, i * 0.045, 0.06, 'triangle', 0.06);
  },
  card: () => noise(0, 0.07, 3500, 0.25),
  check: () => {
    noise(0, 0.05, 300, 0.5);
    noise(0.12, 0.05, 300, 0.5);
  },
  fold: () => noise(0, 0.22, 1200, 0.12),
  allIn: () => {
    for (let i = 0; i < 8; i++) tone(2000 + Math.random() * 1500, i * 0.035, 0.07, 'triangle', 0.05);
  },
  turn: () => {
    tone(880, 0, 0.18, 'sine', 0.08);
    tone(1320, 0.09, 0.25, 'sine', 0.06);
  },
  /** Online: it's your turn. Louder, and plays even if table sounds were never switched on. */
  yourTurn: () => {
    forcing = true;
    try {
      [880, 1175, 1568].forEach((f, i) => tone(f, i * 0.11, 0.28, 'triangle', 0.16));
    } finally {
      forcing = false;
    }
  },
  /** Online: your clock is nearly out. */
  hurry: () => {
    forcing = true;
    try {
      tone(1760, 0, 0.09, 'square', 0.07);
      tone(1760, 0.16, 0.09, 'square', 0.07);
    } finally {
      forcing = false;
    }
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.3, 'triangle', 0.09)),
  lose: () => [392, 330].forEach((f, i) => tone(f, i * 0.14, 0.3, 'sine', 0.07)),
  achievement: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.08, 0.4, 'square', 0.04)),
};

/** The sound for a table event, if any. `human` is your seat. */
export function soundForEvent(e: GameEvent, human: number): (() => void) | null {
  switch (e.kind) {
    case 'deal':
    case 'street':
    case 'draw':
      return sounds.card;
    case 'blind':
      return sounds.chips;
    case 'action':
      if (e.allIn) return sounds.allIn;
      if (e.action === 'fold') return sounds.fold;
      if (e.action === 'check') return sounds.check;
      return sounds.chips;
    case 'award':
      return e.seats.includes(human) ? sounds.win : null;
    default:
      return null;
  }
}
