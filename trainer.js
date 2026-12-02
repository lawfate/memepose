// MemePose – Tanda 2: interfaz de entrenamiento + lógica de disparo de memes
'use strict';

const NONE = 'nada';               // clase de "ninguna pose" (evita falsos disparos)
const STORAGE_KEY = 'memepose.model.v2'; // v2: vector de 2 manos (129 valores)
const RECORD_SECONDS = 3;
const COUNTDOWN_SECONDS = 2;

let knn = new KNNClassifier(5);
let recording = null;              // { label, until } mientras se graban muestras

// Estado de disparo
let candidate = null;              // etiqueta que se está sosteniendo
let candidateSince = 0;
let cooldownUntil = 0;

const $ = id => document.getElementById(id);
const els = {
  newName: $('newMemeName'), addBtn: $('addMemeBtn'), list: $('classList'),
  exportBtn: $('exportBtn'), importInput: $('importInput'),
  pred: $('predLabel'), confBar: $('confBar'), holdBar: $('holdBar'), last: $('lastTrigger'),
  conf: $('confThreshold'), confVal: $('confVal'),
  hold: $('holdMs'), holdVal: $('holdVal'),
  cool: $('cooldownS'), coolVal: $('coolVal'),
  flash: $('flash'), recInfo: $('recInfo'),
};

// ---------- Persistencia ----------
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(knn.toJSON())); } catch (e) { /* sin storage */ }
}

async function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) { knn = KNNClassifier.fromJSON(JSON.parse(raw)); return 'navegador'; }
  } catch (e) { /* ignora */ }
  // Si no hay nada guardado en el navegador, intenta el archivo del proyecto
  try {
    const r = await fetch('modelo_poses.json', { cache: 'no-store' });
    if (r.ok) { knn = KNNClassifier.fromJSON(await r.json()); return 'modelo_poses.json'; }
  } catch (e) { /* no existe */ }
  return null;
}

// ---------- UI de clases ----------
function renderClasses() {
  if (!knn.labels().includes(NONE)) knn.samples[NONE] = knn.samples[NONE] || [];
  els.list.innerHTML = '';
  const ordered = [NONE, ...knn.labels().filter(l => l !== NONE)];
  for (const label of ordered) {
    const row = document.createElement('div');
    row.className = 'cls';
    row.innerHTML = `
      <span class="cls-name">${label === NONE ? 'nada <small>(sin pose)</small>' : escapeHtml(label)}</span>
      <span class="cls-count">${knn.count(label)}</span>
      <button data-act="rec">Grabar ${RECORD_SECONDS}s</button>
      <button data-act="clear" class="sec">Vaciar</button>
      ${label === NONE ? '' : '<button data-act="del" class="sec">✕</button>'}`;
    row.querySelector('[data-act=rec]').onclick = () => startRecording(label);
    row.querySelector('[data-act=clear]').onclick = () => { knn.clearLabel(label); save(); renderClasses(); };
    const del = row.querySelector('[data-act=del]');
    if (del) del.onclick = () => { knn.removeLabel(label); save(); renderClasses(); };
    els.list.appendChild(row);
  }
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

els.addBtn.onclick = () => {
  const name = els.newName.value.trim().toLowerCase().replace(/\s+/g, '_');
  if (!name || name === NONE || knn.labels().includes(name)) return;
  knn.samples[name] = [];
  els.newName.value = '';
  save();
  renderClasses();
};
els.newName.addEventListener('keydown', e => { if (e.key === 'Enter') els.addBtn.click(); });

// ---------- Grabación de muestras ----------
function startRecording(label) {
  if (recording) return;
  let n = COUNTDOWN_SECONDS;
  els.recInfo.textContent = `Prepárate para "${label}"… ${n}`;
  const t = setInterval(() => {
    n--;
    if (n > 0) { els.recInfo.textContent = `Prepárate para "${label}"… ${n}`; return; }
    clearInterval(t);
    recording = { label, until: performance.now() + RECORD_SECONDS * 1000, added: 0 };
    els.recInfo.textContent = `● Grabando "${label}"… mueve un poco la mano (ángulo/distancia)`;
  }, 1000);
}

function finishRecording() {
  els.recInfo.textContent = `✔ ${recording.added} muestras agregadas a "${recording.label}"`;
  recording = null;
  save();
  renderClasses();
}

// ---------- Exportar / importar ----------
els.exportBtn.onclick = () => {
  const blob = new Blob([JSON.stringify(knn.toJSON())], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'modelo_poses.json';
  a.click();
  URL.revokeObjectURL(a.href);
};
els.importInput.onchange = async () => {
  const f = els.importInput.files[0];
  if (!f) return;
  try {
    knn = KNNClassifier.fromJSON(JSON.parse(await f.text()));
    save();
    renderClasses();
    els.recInfo.textContent = `✔ Modelo importado (${knn.totalSamples()} muestras)` +
      (knn.discarded ? ` · ${knn.discarded} descartadas por ser de una versión anterior` : '');
  } catch (e) {
    els.recInfo.textContent = 'Archivo inválido: ' + e.message;
  }
  els.importInput.value = '';
};

// ---------- Ajustes ----------
function bindSlider(input, out, fmt) {
  const upd = () => { out.textContent = fmt(+input.value); };
  input.addEventListener('input', upd);
  upd();
}
bindSlider(els.conf, els.confVal, v => Math.round(v * 100) + '%');
bindSlider(els.hold, els.holdVal, v => v + ' ms');
bindSlider(els.cool, els.coolVal, v => v + ' s');

// ---------- Disparo ----------
function triggerMeme(label) {
  cooldownUntil = performance.now() + (+els.cool.value) * 1000;
  els.last.textContent = `${label} · ${new Date().toLocaleTimeString()}`;
  els.flash.textContent = '🎬 ' + label;
  els.flash.classList.remove('show');
  void els.flash.offsetWidth; // reinicia la animación
  els.flash.classList.add('show');
  // La tanda 3 (OBS) escucha este evento
  window.dispatchEvent(new CustomEvent('meme-triggered', { detail: { label } }));
}

window.onHandsDetected = hands => {
  const now = performance.now();
  const hand = hands.length > 0; // hay al menos una mano

  // Modo grabación: cada frame con mano(s) = 1 muestra
  if (recording) {
    if (hand) { knn.addSample(recording.label, handsToFeatures(hands)); recording.added++; }
    if (now >= recording.until) finishRecording();
    return;
  }

  let label = NONE, conf = 0;
  if (hand) {
    const p = knn.predict(handsToFeatures(hands));
    if (p) { label = p.label; conf = p.confidence; }
  }
  els.pred.textContent = hand ? `${label} (${Math.round(conf * 100)}%)` : 'sin mano';
  els.confBar.style.width = (conf * 100) + '%';

  // Lógica anti falsos positivos: confianza mínima + pose sostenida + cooldown
  const valid = hand && label !== NONE && conf >= +els.conf.value;
  if (!valid) { candidate = null; els.holdBar.style.width = '0%'; return; }
  if (label !== candidate) { candidate = label; candidateSince = now; }

  const inCooldown = now < cooldownUntil;
  const held = now - candidateSince;
  els.holdBar.style.width = inCooldown ? '0%' : Math.min(100, held / +els.hold.value * 100) + '%';
  if (!inCooldown && held >= +els.hold.value) {
    triggerMeme(label);
    candidate = null;
  }
};

// ---------- Inicio ----------
load().then(src => {
  renderClasses();
  if (src) els.recInfo.textContent = `Modelo cargado desde ${src} (${knn.totalSamples()} muestras)`;
});
