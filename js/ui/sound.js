// Tiny WebAudio sound effects + Arabic voice prompts (speechSynthesis).

let ac = null;
const ctx = () => (ac ||= new (window.AudioContext || window.webkitAudioContext)());

function tone(freq, dur = 0.12, type = 'sine', gain = 0.12, when = 0) {
  try {
    const a = ctx();
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, a.currentTime + when);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + when + dur);
    o.connect(g).connect(a.destination);
    o.start(a.currentTime + when);
    o.stop(a.currentTime + when + dur + 0.02);
  } catch {}
}

export const sound = {
  muted: false,
  good() {
    if (this.muted) return;
    tone(660, 0.12, 'triangle');
    tone(880, 0.16, 'triangle', 0.12, 0.1);
  },
  soft() {
    if (!this.muted) tone(300, 0.18, 'sine', 0.07);
  },
  tick() {
    if (!this.muted) tone(1200, 0.05, 'square', 0.04);
  },
  pour() {
    if (!this.muted) tone(180 + Math.random() * 60, 0.05, 'sine', 0.02);
  },
  warn() {
    if (!this.muted) tone(220, 0.25, 'sawtooth', 0.05);
  },
};

import { getLang } from '../i18n.js';

let voices = [];
function pickVoice() {
  voices = speechSynthesis.getVoices();
}
function voiceFor(lang) {
  if (lang === 'ar') return voices.find((v) => /ar[-_]EG/i.test(v.lang)) || voices.find((v) => /^ar/i.test(v.lang)) || null;
  return voices.find((v) => /^en[-_](US|GB)/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

let lastSaid = '';
let lastAt = 0;
export function say(text, { force = false } = {}) {
  if (sound.muted || !('speechSynthesis' in window)) return;
  const voice = voiceFor(getLang());
  if (!voice) return;
  const now = performance.now();
  if (!force && text === lastSaid && now - lastAt < 6000) return;
  lastSaid = text;
  lastAt = now;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[\u{1F000}-\u{1FAFF}☀-➿]/gu, ''));
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
