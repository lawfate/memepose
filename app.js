// MemePose – Tanda 1: cámara + hand-pose-detection + dibujo de keypoints
'use strict';

const video = document.getElementById('video');
const canvas = document.getElementById('overlay');
const ctx = canvas.getContext('2d');
const cameraSelect = document.getElementById('cameraSelect');
const modelTypeSelect = document.getElementById('modelType');
const startBtn = document.getElementById('startBtn');
const statusEl = document.getElementById('status');
const fpsEl = document.getElementById('fps');
const latencyEl = document.getElementById('latency');
const handCountEl = document.getElementById('handCount');
const handednessEl = document.getElementById('handedness');

// Conexiones entre los 21 keypoints de MediaPipe Hands (para dibujar el "esqueleto")
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],         // pulgar
  [0, 5], [5, 6], [6, 7], [7, 8],         // índice
  [5, 9], [9, 10], [10, 11], [11, 12],    // medio
  [9, 13], [13, 14], [14, 15], [15, 16],  // anular
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // meñique + palma
];

let detector = null;
let stream = null;
let running = false;
let lastFrameTime = performance.now();
let fpsSmoothed = 0;

// Hook para las siguientes tandas (clasificador / OBS): recibe las manos de cada frame
window.onHandsDetected = null;

function setStatus(msg) { statusEl.textContent = msg; }

async function getVideoDevices() {
  return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
}

async function listCameras() {
  // Pedimos permiso para que enumerateDevices entregue los nombres de las cámaras.
  // Si la cámara por defecto está ocupada (p. ej. la webcam la usa OBS), no abortamos:
  // probamos las demás cámaras una por una hasta obtener el permiso.
  let permError = null;
  try {
    const tmp = await navigator.mediaDevices.getUserMedia({ video: true });
    tmp.getTracks().forEach(t => t.stop());
  } catch (e) {
    permError = e;
  }
  let devices = await getVideoDevices();
  if (permError && devices.every(d => !d.label)) {
    for (const d of devices) {
      try {
        const tmp = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } } });
        tmp.getTracks().forEach(t => t.stop());
        permError = null;
        break;
      } catch (e) { /* ocupada o sin permiso: siguiente */ }
    }
    devices = await getVideoDevices();
  }
  if (permError && devices.every(d => !d.label)) {
    setStatus('No se pudo acceder a ninguna cámara: ' + permError.message);
    return;
  }
  const previous = cameraSelect.value;
  cameraSelect.innerHTML = '';
  for (const d of devices) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label || `Cámara ${cameraSelect.length + 1}`;
    cameraSelect.appendChild(opt);
  }
  // Mantiene la selección anterior; si no hay, preselecciona la cámara virtual de OBS
  const obsCam = devices.find(d => /obs/i.test(d.label));
  if (previous && devices.some(d => d.deviceId === previous)) cameraSelect.value = previous;
  else if (obsCam) cameraSelect.value = obsCam.deviceId;
  if (!running) {
    setStatus(!devices.length ? 'No se encontraron cámaras.'
      : obsCam ? 'Listo. Elige cámara e inicia.'
      : 'No aparece "OBS Virtual Camera": inicia la cámara virtual en OBS.');
  }
}

// Si se conecta/desconecta una cámara (o se instala la virtual), refresca la lista
navigator.mediaDevices.addEventListener('devicechange', () => listCameras());

async function startCamera(deviceId) {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
}

async function createDetector(modelType) {
  if (detector) { detector.dispose(); detector = null; }
  const model = handPoseDetection.SupportedModels.MediaPipeHands;
  // Runtime "mediapipe": WASM + modelo .tflite servidos desde node_modules (100 % local)
  detector = await handPoseDetection.createDetector(model, {
    runtime: 'mediapipe',
    modelType,
    maxHands: 2,
    solutionPath: new URL('node_modules/@mediapipe/hands', location.href).href,
  });
}

function drawHands(hands) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const hand of hands) {
    const kp = hand.keypoints;
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 3;
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(kp[a].x, kp[a].y);
      ctx.lineTo(kp[b].x, kp[b].y);
      ctx.stroke();
    }
    for (const p of kp) {
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

async function loop() {
  if (!running) return;
  let hands = [];
  const t0 = performance.now();
  try {
    hands = await detector.estimateHands(video, { flipHorizontal: false });
  } catch (e) {
    console.error(e);
  }
  const t1 = performance.now();

  drawHands(hands);

  // Métricas de rendimiento (criterio 4.1.1: velocidad de respuesta)
  const dt = t1 - lastFrameTime;
  lastFrameTime = t1;
  fpsSmoothed = fpsSmoothed ? fpsSmoothed * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
  fpsEl.textContent = fpsSmoothed.toFixed(1);
  latencyEl.textContent = (t1 - t0).toFixed(1) + ' ms';
  handCountEl.textContent = hands.length;
  // Nota: la imagen se muestra espejada, por eso MediaPipe puede reportar la mano opuesta
  handednessEl.textContent = hands.length
    ? hands.map(h => `${h.handedness} ${(h.score * 100).toFixed(0)}%`).join(' · ')
    : '–';

  if (typeof window.onHandsDetected === 'function') window.onHandsDetected(hands);

  // requestAnimationFrame se detiene si la ventana está minimizada u oculta;
  // en ese caso se usa setTimeout (~30 FPS) para que la detección no se corte en pleno stream.
  if (document.hidden) setTimeout(loop, 33);
  else requestAnimationFrame(loop);
}

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  running = false;
  try {
    setStatus('Iniciando cámara…');
    await startCamera(cameraSelect.value);
    setStatus('Cargando modelo MediaPipe Hands (' + modelTypeSelect.value + ')…');
    await createDetector(modelTypeSelect.value);
    setStatus('Detectando ✔');
    running = true;
    startBtn.textContent = 'Reiniciar detección';
    loop();
  } catch (e) {
    console.error(e);
    setStatus(e.name === 'NotReadableError'
      ? 'Esa cámara está ocupada (probablemente por OBS). Elige "OBS Virtual Camera".'
      : 'Error: ' + e.message);
  } finally {
    startBtn.disabled = false;
  }
});

listCameras();
