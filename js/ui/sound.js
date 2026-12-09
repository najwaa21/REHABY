// Tiny WebAudio sound effects + voice prompts (Egyptian-Arabic clips, else speechSynthesis).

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

// Pre-recorded Egyptian-Arabic clips (tools/gen_voice_ar.py, Edge neural TTS,
// ar-EG-SalmaNeural). Matched by the exact text the app says, or by key for
// sentences that contain a live number. Anything without a clip (or English)
// falls back to the browser's speechSynthesis.
const CLIP_DIR = 'assets/voice/ar/';
const clips = { byKey: null, byText: new Map(), cache: new Map() };
fetch(CLIP_DIR + 'manifest.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((m) => {
    if (!m) return;
    clips.byKey = {};
    for (const [k, v] of Object.entries(m.clips)) {
      clips.byKey[k] = v.file;
      if (v.match) clips.byText.set(v.match, k);
    }
  })
  .catch(() => {});
let current = null;

function playClip(key) {
  let a = clips.cache.get(key);
  if (!a) {
    a = new Audio(CLIP_DIR + clips.byKey[key]);
    a.preload = 'auto';
    clips.cache.set(key, a);
  }
  if (current && current !== a) current.pause();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  a.currentTime = 0;
  current = a;
  a.play().catch(() => {});
  return true;
}

/** Which clip (if any) would be used for this text/key in the current language. */
export function clipFor(text, key = null) {
  if (getLang() !== 'ar' || !clips.byKey) return null;
  if (key && clips.byKey[key]) return key;
  return clips.byText.get(text) || null;
}

let lastSaid = '';
let lastAt = 0;
export function say(text, { force = false, key = null } = {}) {
  if (sound.muted) return;
  const now = performance.now();
  const id = key || text;
  if (!force && id === lastSaid && now - lastAt < 6000) return;
  lastSaid = id;
  lastAt = now;
  const clip = clipFor(text, key);
  if (clip) return playClip(clip);
  if (!('speechSynthesis' in window)) return;
  const voice = voiceFor(getLang());
  if (!voice) return;
  current?.pause();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
