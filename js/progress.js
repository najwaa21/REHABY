// Patient progress log — saved ONLY on this device (localStorage).
// Nothing is uploaded; the patient can erase it at any time.
//
// entry kinds:
//   run   {kind:'run', ts, track, id, successes, attempts, duration, demand, symmetry, sim}
//   calib {kind:'calib', ts, track, rom (hand) | smileSym (face)}

const KEY = 'rehaby.progress.v1';
export const DAILY_GOAL = 3; // exercises per day

let data = load();

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && Array.isArray(d.entries)) return d;
  } catch {}
  return { entries: [], sample: false };
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {}
}

export const entries = () => data.entries;
export const isSample = () => data.sample;

export function addEntry(e) {
  if (data.sample) data = { entries: [], sample: false }; // real data replaces the sample
  data.entries.push({ ts: Date.now(), ...e });
  if (data.entries.length > 3000) data.entries.splice(0, data.entries.length - 3000);
  save();
}

export function clearAll() {
  data = { entries: [], sample: false };
  save();
}

const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/** Aggregates for the progress screen. */
export function stats(now = Date.now()) {
  const runs = data.entries.filter((e) => e.kind === 'run');
  const calibs = data.entries.filter((e) => e.kind === 'calib');
  const byDay = new Map();
  for (const r of runs) {
    const k = dayKey(r.ts);
    const d = byDay.get(k) || { hand: 0, face: 0, runs: 0, minutes: 0 };
    d[r.track] += r.successes;
    d.runs++;
    d.minutes += (r.duration || 0) / 60;
    byDay.set(k, d);
  }
  // streak of consecutive days with ≥1 exercise, ending today (or yesterday)
  let streak = 0;
  const day = 86400000;
  let t = now;
  if (!byDay.has(dayKey(t))) t -= day;
  while (byDay.has(dayKey(t))) {
    streak++;
    t -= day;
  }
  const last14 = [];
  for (let i = 13; i >= 0; i--) {
    const ts = now - i * day;
    last14.push({ ts, ...(byDay.get(dayKey(ts)) || { hand: 0, face: 0, runs: 0, minutes: 0 }) });
  }
  const per = {};
  for (const r of runs) {
    const p = (per[r.id] ||= { id: r.id, track: r.track, count: 0, best: 0, last: null, firstDemand: r.demand, lastDemand: r.demand });
    p.count++;
    p.best = Math.max(p.best, r.successes);
    p.last = r;
    p.lastDemand = r.demand;
  }
  return {
    totalRuns: runs.length,
    totalMoves: runs.reduce((a, r) => a + r.successes, 0),
    minutes: runs.reduce((a, r) => a + (r.duration || 0), 0) / 60,
    today: byDay.get(dayKey(now))?.runs || 0,
    streak,
    last14,
    per,
    handRom: calibs.filter((c) => c.track === 'hand' && c.rom != null).map((c) => ({ ts: c.ts, v: c.rom })),
    faceSym: [
      ...calibs.filter((c) => c.track === 'face' && c.smileSym != null).map((c) => ({ ts: c.ts, v: c.smileSym })),
      ...runs.filter((r) => r.track === 'face' && r.symmetry != null).map((r) => ({ ts: r.ts, v: r.symmetry })),
    ].sort((a, b) => a.ts - b.ts),
  };
}

/** Three weeks of believable sample progress, clearly marked as sample data. */
export function loadSample() {
  const day = 86400000;
  const now = Date.now();
  const entries = [];
  const handIds = ['fruit', 'bread', 'grape', 'tea', 'key', 'money'];
  const faceIds = ['smile', 'brow', 'eye', 'pucker', 'jaw', 'puff'];
  let rnd = 7;
  const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  for (let d = 20; d >= 0; d--) {
    if (d % 7 === 3 || (d % 5 === 4 && d > 10)) continue; // a few rest days
    const prog = 1 - d / 20; // 0 → 1 over three weeks
    const ts = now - d * day - 3600000 * (2 + r() * 6);
    if (d % 4 === 0) entries.push({ kind: 'calib', track: 'hand', ts, rom: Math.round(34 + prog * 26 + r() * 4) });
    if (d % 4 === 1) entries.push({ kind: 'calib', track: 'face', ts, smileSym: Math.round(46 + prog * 30 + r() * 5) });
    const n = 2 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const face = k % 2 === 1;
      const id = (face ? faceIds : handIds)[Math.floor(r() * 6)];
      const succ = Math.round((face ? 5 : 7) + prog * (face ? 6 : 9) + r() * 3);
      entries.push({
        kind: 'run',
        track: face ? 'face' : 'hand',
        id,
        ts: ts + k * 120000,
        successes: succ,
        attempts: succ + Math.round(4 - prog * 3 + r() * 2),
        duration: 60,
        demand: 0.55 + prog * 0.4 + r() * 0.05,
        symmetry: face && ['smile', 'brow', 'eye'].includes(id) ? Math.round(50 + prog * 28 + r() * 6) : null,
      });
    }
  }
  data = { entries, sample: true };
  save();
}
