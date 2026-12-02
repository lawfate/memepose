// MemePose – Tanda 3: integración con OBS vía obs-websocket v5
'use strict';

const SOURCE_PREFIX = 'MemePose - ';
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;
const VIDEO_SAFETY_MS = 30000; // si OBS no avisa el fin del video, se oculta igual a los 30 s

const obsEls = {
  url: document.getElementById('obsUrl'),
  pass: document.getElementById('obsPass'),
  folder: document.getElementById('obsFolder'),
  btn: document.getElementById('obsConnectBtn'),
  status: document.getElementById('obsStatus'),
};

const obs = new OBSWebSocket();
let obsConnected = false;
let memeConfig = { carpeta: '', memes: {} };
let current = null; // { label, sceneName, itemId, timer }

function obsStatus(msg, ok) {
  obsEls.status.textContent = msg;
  obsEls.status.style.color = ok ? 'var(--acc)' : 'var(--warn)';
}

function joinPath(folder, file) {
  return folder.replace(/[\\/]+$/, '') + '\\' + file;
}

function sourceSettings(meme) {
  const file = joinPath(obsEls.folder.value.trim(), meme.archivo);
  if (IMAGE_EXT.test(meme.archivo)) {
    return { kind: 'image_source', settings: { file } };
  }
  return {
    kind: 'ffmpeg_source',
    settings: {
      local_file: file,
      is_local_file: true,
      restart_on_activate: true,   // al mostrarse, parte desde el inicio
      close_when_inactive: true,   // libera el archivo cuando está oculto
      clear_on_media_end: true,    // no deja pegado el último frame
    },
  };
}

/** Asegura que la fuente del meme exista y esté (oculta) en la escena indicada. Devuelve el sceneItemId. */
async function ensureMemeSource(sceneName, label) {
  const meme = memeConfig.memes[label];
  const inputName = SOURCE_PREFIX + label;
  const { kind, settings } = sourceSettings(meme);

  const { inputs } = await obs.call('GetInputList');
  const exists = inputs.some(i => i.inputName === inputName);

  if (!exists) {
    const { sceneItemId } = await obs.call('CreateInput', {
      sceneName, inputName, inputKind: kind, inputSettings: settings, sceneItemEnabled: false,
    });
    await fitToCanvas(sceneName, sceneItemId);
    return sceneItemId;
  }

  // Ya existe: actualiza la ruta del archivo por si cambió la carpeta
  await obs.call('SetInputSettings', { inputName, inputSettings: settings, overlay: true });
  try {
    const { sceneItemId } = await obs.call('GetSceneItemId', { sceneName, sourceName: inputName });
    return sceneItemId;
  } catch {
    // Existe en otra escena pero no en esta: se agrega
    const { sceneItemId } = await obs.call('CreateSceneItem', { sceneName, sourceName: inputName, sceneItemEnabled: false });
    await fitToCanvas(sceneName, sceneItemId);
    return sceneItemId;
  }
}

/** Ajusta la fuente al lienzo completo manteniendo proporción (solo al crearla; luego puedes moverla en OBS). */
async function fitToCanvas(sceneName, sceneItemId) {
  const { baseWidth, baseHeight } = await obs.call('GetVideoSettings');
  await obs.call('SetSceneItemTransform', {
    sceneName, sceneItemId,
    sceneItemTransform: {
      positionX: 0, positionY: 0, alignment: 5,
      boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0,
      boundsWidth: baseWidth, boundsHeight: baseHeight,
    },
  });
}

async function prepareAll() {
  const { currentProgramSceneName } = await obs.call('GetCurrentProgramScene');
  const labels = Object.keys(memeConfig.memes);
  for (const label of labels) await ensureMemeSource(currentProgramSceneName, label);
  return { scene: currentProgramSceneName, count: labels.length };
}

async function hideCurrent() {
  if (!current) return;
  const c = current;
  current = null;
  clearTimeout(c.timer);
  try {
    await obs.call('SetSceneItemEnabled', { sceneName: c.sceneName, sceneItemId: c.itemId, sceneItemEnabled: false });
  } catch (e) { console.warn('No se pudo ocultar', e); }
}

async function playMeme(label) {
  if (!obsConnected) return;
  const meme = memeConfig.memes[label];
  if (!meme) { obsStatus(`⚠ "${label}" no está en memes.json`); return; }
  try {
    await hideCurrent();
    const { currentProgramSceneName: sceneName } = await obs.call('GetCurrentProgramScene');
    const itemId = await ensureMemeSource(sceneName, label);
    await obs.call('SetSceneItemEnabled', { sceneName, sceneItemId: itemId, sceneItemEnabled: true });

    const isImage = IMAGE_EXT.test(meme.archivo);
    if (!isImage) {
      await obs.call('TriggerMediaInputAction', {
        inputName: SOURCE_PREFIX + label, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART',
      });
    }
    const ms = isImage ? (meme.duracion || 3) * 1000 : VIDEO_SAFETY_MS;
    current = { label, sceneName, itemId, timer: setTimeout(hideCurrent, ms) };
    obsStatus(`▶ Reproduciendo "${label}" en "${sceneName}"`, true);
  } catch (e) {
    console.error(e);
    obsStatus('Error al reproducir: ' + e.message);
  }
}

// Al terminar un video, OBS avisa y se oculta la fuente
obs.on('MediaInputPlaybackEnded', ({ inputName }) => {
  if (current && inputName === SOURCE_PREFIX + current.label) hideCurrent();
});

obs.on('ConnectionClosed', () => {
  obsConnected = false;
  obsEls.btn.textContent = 'Conectar a OBS';
  obsStatus('Desconectado de OBS');
});

obsEls.btn.addEventListener('click', async () => {
  if (obsConnected) { await obs.disconnect(); return; }
  obsEls.btn.disabled = true;
  try {
    obsStatus('Conectando…');
    await obs.connect(obsEls.url.value.trim(), obsEls.pass.value || undefined);
    obsConnected = true;
    try { localStorage.setItem('memepose.obs', JSON.stringify({ url: obsEls.url.value, folder: obsEls.folder.value })); } catch {}
    obsStatus('Preparando fuentes…');
    const { scene, count } = await prepareAll();
    obsEls.btn.textContent = 'Desconectar';
    obsStatus(`✔ Conectado · ${count} memes listos en "${scene}"`, true);
  } catch (e) {
    console.error(e);
    obsStatus('No se pudo conectar: ' + (e.message || e));
    try { await obs.disconnect(); } catch {}
  } finally {
    obsEls.btn.disabled = false;
  }
});

window.addEventListener('meme-triggered', e => playMeme(e.detail.label));

// Carga configuración: memes.json del proyecto + lo último usado en este navegador (sin contraseña)
(async () => {
  try {
    const r = await fetch('memes.json', { cache: 'no-store' });
    memeConfig = await r.json();
    obsEls.folder.value = memeConfig.carpeta || '';
  } catch (e) {
    obsStatus('No se pudo leer memes.json');
  }
  try {
    const saved = JSON.parse(localStorage.getItem('memepose.obs') || 'null');
    if (saved) { obsEls.url.value = saved.url || obsEls.url.value; obsEls.folder.value = saved.folder || obsEls.folder.value; }
  } catch {}
})();
