// MemePose – Tanda 2: normalización de keypoints + clasificador KNN
'use strict';

const HAND_SIZE = 63;                       // 21 puntos × (x, y, z)
const FEATURE_SIZE = HAND_SIZE * 2 + 3;     // mano izq + mano der + posición relativa = 129

/**
 * Convierte UNA mano en 63 valores invariantes a posición y tamaño:
 *  1. Usa keypoints3D (metros, relativos a la mano) si existen; si no, los 2D.
 *  2. Traslada todo para que la muñeca (punto 0) quede en el origen.
 *  3. Escala por la distancia muñeca → base del dedo medio (punto 9).
 */
function handFeatures(hand, out, offset) {
  const pts = (hand.keypoints3D && hand.keypoints3D.length === 21) ? hand.keypoints3D : hand.keypoints;
  const w = pts[0];
  const m = pts[9];
  const scale = Math.hypot(m.x - w.x, m.y - w.y, (m.z || 0) - (w.z || 0)) || 1;
  for (let i = 0; i < 21; i++) {
    out[offset + i * 3]     = (pts[i].x - w.x) / scale;
    out[offset + i * 3 + 1] = (pts[i].y - w.y) / scale;
    out[offset + i * 3 + 2] = ((pts[i].z || 0) - (w.z || 0)) / scale;
  }
}

/** Tamaño de la mano en píxeles (muñeca → base del dedo medio), para normalizar distancias en pantalla. */
function handPixelSize(hand) {
  const w = hand.keypoints[0], m = hand.keypoints[9];
  return Math.hypot(m.x - w.x, m.y - w.y) || 1;
}

/**
 * Convierte las manos detectadas (0, 1 o 2) en un vector de 129 valores:
 *  [0..62]    mano izquierda (ceros si no está)
 *  [63..125]  mano derecha   (ceros si no está)
 *  [126..128] vector muñeca izq → muñeca der, en "tamaños de mano" (ceros si falta alguna)
 * Así el KNN distingue poses de una mano, de dos manos y su posición relativa.
 */
function handsToFeatures(hands) {
  const v = new Float32Array(FEATURE_SIZE);
  if (!hands.length) return v;

  let left = null, right = null;
  if (hands.length === 1) {
    if (hands[0].handedness === 'Left') left = hands[0]; else right = hands[0];
  } else {
    const [a, b] = hands;
    if (a.handedness !== b.handedness) {
      left = a.handedness === 'Left' ? a : b;
      right = left === a ? b : a;
    } else {
      // MediaPipe a veces etiqueta ambas igual: se ordenan por posición en pantalla
      [left, right] = a.keypoints[0].x <= b.keypoints[0].x ? [a, b] : [b, a];
    }
  }

  if (left) handFeatures(left, v, 0);
  if (right) handFeatures(right, v, HAND_SIZE);
  if (left && right) {
    const s = (handPixelSize(left) + handPixelSize(right)) / 2;
    const lw = left.keypoints[0], rw = right.keypoints[0];
    v[HAND_SIZE * 2]     = (rw.x - lw.x) / s;
    v[HAND_SIZE * 2 + 1] = (rw.y - lw.y) / s;
    v[HAND_SIZE * 2 + 2] = 0; // reservado (profundidad relativa no fiable en 2D)
  }
  return v;
}

function sqDist(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return s;
}

/** KNN simple: guarda muestras etiquetadas y predice por votación de los k vecinos más cercanos. */
class KNNClassifier {
  constructor(k = 5) {
    this.k = k;
    this.samples = {}; // { etiqueta: [Float32Array, ...] }
  }

  addSample(label, vec) {
    (this.samples[label] ||= []).push(vec);
  }

  clearLabel(label) { this.samples[label] = []; }
  removeLabel(label) { delete this.samples[label]; }
  count(label) { return (this.samples[label] || []).length; }
  labels() { return Object.keys(this.samples); }
  totalSamples() { return this.labels().reduce((n, l) => n + this.count(l), 0); }

  /** Devuelve { label, confidence (0..1), distance } o null si no hay datos. */
  predict(vec) {
    const neighbors = [];
    for (const [label, list] of Object.entries(this.samples)) {
      for (const s of list) neighbors.push({ label, d: sqDist(vec, s) });
    }
    if (!neighbors.length) return null;
    neighbors.sort((a, b) => a.d - b.d);
    const k = Math.min(this.k, neighbors.length);
    const votes = {};
    for (let i = 0; i < k; i++) votes[neighbors[i].label] = (votes[neighbors[i].label] || 0) + 1;
    let best = null;
    for (const [label, n] of Object.entries(votes)) if (!best || n > best.n) best = { label, n };
    return { label: best.label, confidence: best.n / k, distance: Math.sqrt(neighbors[0].d) };
  }

  toJSON() {
    const out = { version: 1, k: this.k, samples: {} };
    for (const [l, list] of Object.entries(this.samples)) {
      out.samples[l] = list.map(v => Array.from(v, x => +x.toFixed(4)));
    }
    return out;
  }

  static fromJSON(obj) {
    const c = new KNNClassifier(obj.k || 5);
    c.discarded = 0;
    for (const [l, list] of Object.entries(obj.samples || {})) {
      // Descarta muestras de versiones anteriores (otro tamaño de vector)
      const ok = list.filter(a => a.length === FEATURE_SIZE);
      c.discarded += list.length - ok.length;
      c.samples[l] = ok.map(a => Float32Array.from(a));
    }
    return c;
  }
}
