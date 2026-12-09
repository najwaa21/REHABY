// Geometric feature extraction from MediaPipe's 21 hand landmarks.
//
//  Landmark map:          8   12  16  20
//                         7   11  15  19
//              4          6   10  14  18
//               3         5    9  13  17
//                 2
//                   1           0 (wrist)
//
// We use *world* landmarks (metres, hand-centred) for joint angles and
// distances, so the features don't change with the hand's distance from the
// camera, and *image* landmarks only for on-screen position.

import { clamp01 } from './filters.js';

export const FINGERS = [
  [1, 2, 3, 4], // thumb
  [5, 6, 7, 8], // index
  [9, 10, 11, 12], // middle
  [13, 14, 15, 16], // ring
  [17, 18, 19, 20], // pinky
];

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const len = (a) => Math.hypot(a.x, a.y, a.z);
const norm = (a) => {
  const l = len(a) || 1e-9;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / ((len(a) * len(b)) || 1e-9))));
export const dist3 = (a, b) => len(sub(a, b));

/** Total bend (radians) along a chain of joints: sum of angles between consecutive bones. */
function chainBend(points) {
  let s = 0;
  for (let i = 0; i < points.length - 2; i++) {
    s += angleBetween(sub(points[i + 1], points[i]), sub(points[i + 2], points[i + 1]));
  }
  return s;
}

/**
 * Per-finger extension in [0..1] (1 = straight, 0 = fully curled).
 * Long fingers: bones wrist→MCP→PIP→DIP→tip (MCP+PIP+DIP flexion, ~4.2 rad in a full fist).
 * Thumb: CMC→MCP→IP→tip (~1.8 rad fully flexed).
 */
export function fingerExtensions(w) {
  return FINGERS.map((ids, i) => {
    const pts = i === 0 ? ids.map((k) => w[k]) : [w[0], ...ids.map((k) => w[k])];
    const maxBend = i === 0 ? 1.8 : 4.2;
    return clamp01(1 - chainBend(pts) / maxBend);
  });
}

/** Palm normal from wrist / index-MCP / pinky-MCP triangle. */
export function palmNormal(w) {
  return norm(cross(sub(w[5], w[0]), sub(w[17], w[0])));
}

/**
 * Forearm rotation (pronation/supination) in degrees relative to a neutral
 * palm normal captured at calibration: both normals are projected onto the
 * plane perpendicular to the hand's long axis and the angle between them is
 * measured. Works whether the hand points up or toward the camera.
 */
export function rollFromNeutral(normal, axis, neutral) {
  if (!neutral) return 0;
  const proj = (v) => {
    const d = dot(v, axis);
    return { x: v.x - axis.x * d, y: v.y - axis.y * d, z: v.z - axis.z * d };
  };
  const a = proj(neutral);
  const b = proj(normal);
  if (len(a) < 0.15 || len(b) < 0.15) return 0;
  return (angleBetween(a, b) * 180) / Math.PI;
}

/** All raw (uncalibrated) features of one hand. */
export function extractFeatures(lm, wl) {
  const ext = fingerExtensions(wl);
  const handSize = dist3(wl[0], wl[9]) || 1e-3;
  const palmIds = [0, 5, 9, 13, 17];
  const palm = {
    x: palmIds.reduce((s, i) => s + lm[i].x, 0) / palmIds.length,
    y: palmIds.reduce((s, i) => s + lm[i].y, 0) / palmIds.length,
  };
  return {
    ext,
    open: (ext[1] + ext[2] + ext[3] + ext[4]) / 4, // grasp aperture (fist ↔ open hand)
    pinch: dist3(wl[4], wl[8]) / handSize, // thumb–index gap normalised by hand size
    normal: palmNormal(wl),
    axis: norm(sub(wl[9], wl[0])),
    palm,
    pinchPt: { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 },
  };
}

export function averageNormal(normals) {
  const s = normals.reduce((a, n) => ({ x: a.x + n.x, y: a.y + n.y, z: a.z + n.z }), { x: 0, y: 0, z: 0 });
  return norm(s);
}
