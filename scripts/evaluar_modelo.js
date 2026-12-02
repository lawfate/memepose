// Evalúa el modelo KNN (modelo_poses.json) reservando el último 20 % de muestras de cada clase.
// Uso: npm test  → falla (exit 1) si la precisión global baja del umbral mínimo (útil en CI).
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
eval(fs.readFileSync(path.join(root, 'classifier.js'), 'utf8') + ';globalThis.K = KNNClassifier;');

const MIN_ACCURACY = 0.90;
const m = JSON.parse(fs.readFileSync(path.join(root, 'modelo_poses.json'), 'utf8'));
const train = new K(m.k || 5), test = [];
for (const [l, s] of Object.entries(m.samples)) {
  const cut = Math.floor(s.length * 0.8);
  s.forEach((v, i) => (i < cut ? train.addSample(l, Float32Array.from(v)) : test.push([l, Float32Array.from(v)])));
}
const labels = Object.keys(m.samples), cm = {};
labels.forEach(a => { cm[a] = {}; labels.forEach(b => (cm[a][b] = 0)); });
let ok = 0;
const t0 = performance.now();
for (const [l, v] of test) { const p = train.predict(v).label; cm[l][p]++; if (p === l) ok++; }
const ms = (performance.now() - t0) / test.length;
const acc = ok / test.length;

console.log(`Muestras: ${train.totalSamples()} entrenamiento / ${test.length} prueba`);
console.log(`Precisión global: ${(acc * 100).toFixed(1)}% | tiempo KNN por frame: ${ms.toFixed(2)} ms`);
console.log('Matriz de confusión (fila = real, columna = predicho):');
console.log(''.padEnd(16) + labels.map(l => l.slice(0, 9).padStart(10)).join(''));
for (const a of labels) {
  const tot = Object.values(cm[a]).reduce((x, y) => x + y, 0);
  console.log(a.padEnd(16) + labels.map(b => String(cm[a][b]).padStart(10)).join('') + `   recall ${(cm[a][a] / tot * 100).toFixed(1)}%`);
}
if (acc < MIN_ACCURACY) { console.error(`✖ Precisión bajo el mínimo (${MIN_ACCURACY * 100}%)`); process.exit(1); }
console.log(`✔ Precisión sobre el mínimo (${MIN_ACCURACY * 100}%)`);
