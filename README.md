# MemePose

Página web que reconoce poses de mano con **TensorFlow.js – Hand Pose Detection (MediaPipe Hands)** y reproduce el meme correspondiente en **OBS Studio** mediante obs-websocket.

## Requisitos
- Google Chrome
- Python 3 (servidor local) — o Node.js
- OBS Studio 28 o superior (WebSocket y Cámara Virtual integrados)

## Uso rápido
1. **OBS**
   - *Herramientas → Configuración del servidor WebSocket*: habilitar (puerto 4455) y copiar la contraseña.
   - *Cámara virtual → ⚙ → Tipo de salida: Fuente → tu webcam* → **Iniciar cámara virtual**.
2. Doble clic en **`iniciar_memepose.bat`** (o `python -m http.server 8080` y abrir http://localhost:8080).
3. En la página:
   - Cámara: **OBS Virtual Camera** → **Iniciar detección**.
   - OBS: escribir la contraseña. Si el proyecto está en otra carpeta, corregir **Carpeta de memes** con la ruta absoluta de `memes\`. → **Conectar a OBS**.
4. Hacer las poses: `ardilla`, `absolute_cinema`, `gato_pensando`, `desvanecerse`.

El modelo entrenado se carga automáticamente desde `modelo_poses.json`.

## Agregar un meme
1. Copiar el video/imagen a `memes\` y declararlo en `memes.json`.
2. En la página: escribir el mismo nombre → **Agregar** → **Grabar 3s** (3–4 veces).
3. **Exportar modelo** y reemplazar `modelo_poses.json`.
4. `npm test` para validar la precisión (mínimo 90 %).

## Estructura
| Archivo | Función |
|---|---|
| `index.html` | Interfaz |
| `app.js` | Cámara + MediaPipe Hands + bucle de inferencia |
| `classifier.js` | Normalización (129 valores) + KNN |
| `trainer.js` | Entrenamiento y lógica de disparo |
| `obs.js` | Integración con OBS (obs-websocket v5) |
| `memes.json`, `memes/` | Memes |
| `modelo_poses.json` | Dataset / modelo entrenado |
| `scripts/evaluar_modelo.js` | Evaluación (`npm test`) |
| `.github/workflows/ci.yml` | Integración continua |

> El zip incluye solo los archivos de `node_modules` que usa la página. Para restaurar todas las dependencias (y poder correr `npm test`): `npm install`.
