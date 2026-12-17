// Paint booth: 3D preview of a livery on a local car mesh (.glb), plus the
// showroom link that writes the livery into LMU and shows the game window.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  FINISHES, REGIONS, decodeImage, canvasTexture, classifyRegions,
  buildSurfaceCanvas, checkerCanvas,
} from './livery.js';
import { drawUVWireframe, uvInRangeRatio, exportUVPng, uvAttributeName } from './uv.js';
import { canvasToTga } from './tga.js';
import { GameView } from './gameview.js';
import {
  ShowroomLink, FileWatcher, canWriteFolders, canPickFiles, loadSettings, saveSettings,
  gameState, requestReload, captureWindow,
} from './showroom.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const LIVERY_NAME = /skin|livery|body|paint/i;

const state = {
  rig: new THREE.Group(),        // holds the model; carries orientation fixes
  model: null,
  modelName: '',
  groups: new Map(),             // material name -> { meshes, tris, livery }
  liveryCanvas: checkerCanvas(),
  liveryName: 'UV checker',
  liveryLoaded: false,           // false while the UV checker is showing
  regions: null,
  regionCanvas: null,            // exact region colours, written to the game as-is
  regionName: '',
  finishes: Object.fromEntries(REGIONS.map((r) => [r.id, r.finish])),
  uvChannel: 0,
  flipV: false,
  view: '3d',
};

// ---------- renderer and scene ----------

const viewport = $('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1d22);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(3, 6, 4);
scene.add(sun, state.rig);

const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
camera.position.set(6, 2.5, 6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
let grid = null;

const liveryMaterial = new THREE.MeshPhysicalMaterial({
  metalness: 1, roughness: 1, clearcoat: 1, clearcoatRoughness: 0.06,
});
let surfaceCanvas = buildSurfaceCanvas(null, state.finishes);

function resize() {
  const { clientWidth: w, clientHeight: h } = viewport;
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fitCamera();
  if (state.view === 'uv') drawUVView();
}
new ResizeObserver(resize).observe(viewport);

// Keep the whole car in view at the current angle, for any pane shape: fit the
// bounding sphere to the narrower of the vertical and horizontal fields of view.
let fitRadius = 0;
function fitCamera() {
  if (!fitRadius) return;
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const distance = fitRadius / Math.sin(Math.min(vFov, hFov) / 2);
  const dir = camera.position.clone().sub(controls.target).normalize();
  camera.position.copy(controls.target).addScaledVector(dir, distance);
}

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

// ---------- textures ----------

// Re-upload paint and surface maps (after a new livery, region map or finish).
function refreshTextures() {
  const oldMap = liveryMaterial.map;
  const oldSurf = liveryMaterial.metalnessMap;
  const surf = canvasTexture(surfaceCanvas, { color: false });
  liveryMaterial.map = canvasTexture(state.liveryCanvas, { color: true });
  liveryMaterial.metalnessMap = liveryMaterial.roughnessMap = liveryMaterial.clearcoatMap = surf;
  oldMap?.dispose();
  oldSurf?.dispose();
  applyUVSettings();
}

// UV set and V flip live on the textures; changing the set needs a recompile.
function applyUVSettings() {
  for (const tex of [liveryMaterial.map, liveryMaterial.metalnessMap]) {
    if (!tex) continue;
    tex.channel = state.uvChannel;
    tex.repeat.set(1, state.flipV ? -1 : 1);
    tex.offset.set(0, state.flipV ? 1 : 0);
  }
  liveryMaterial.needsUpdate = true;
  if (state.view === 'uv') drawUVView();
}

function rebuildSurface() {
  surfaceCanvas = buildSurfaceCanvas(state.regions, state.finishes);
  refreshTextures();
}

// ---------- model ----------

async function loadModel(file) {
  const gltf = await new GLTFLoader().parseAsync(await file.arrayBuffer(), '');
  if (state.model) {
    state.rig.remove(state.model);
    state.model.traverse((o) => o.geometry?.dispose());
  }
  state.model = gltf.scene;
  state.modelName = file.name;
  state.rig.add(state.model);
  collectGroups();
  fillUVChannels();
  applyMaterials();
  frame();
  renderModelInfo();
  $('drop-hint').hidden = true;
}

function collectGroups() {
  state.groups.clear();
  state.model.traverse((o) => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material)) o.material = o.material[0];
    o.userData.originalMaterial = o.material;
    const name = o.material.name || `material ${state.groups.size + 1}`;
    if (!state.groups.has(name)) state.groups.set(name, { meshes: [], tris: 0, livery: false });
    const g = state.groups.get(name);
    g.meshes.push(o);
    const geo = o.geometry;
    g.tris += (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
  });
  const named = [...state.groups.entries()].filter(([n]) => LIVERY_NAME.test(n));
  if (named.length) named.forEach(([, g]) => { g.livery = true; });
  else {
    const biggest = [...state.groups.values()].sort((a, b) => b.tris - a.tris)[0];
    if (biggest) biggest.livery = true;
  }
  renderMaterialList();
}

function liveryMeshes() {
  return [...state.groups.values()].filter((g) => g.livery).flatMap((g) => g.meshes);
}

function applyMaterials() {
  for (const g of state.groups.values()) {
    for (const m of g.meshes) m.material = g.livery ? liveryMaterial : m.userData.originalMaterial;
  }
  renderUVInfo();
  if (state.view === 'uv') drawUVView();
}

function frame() {
  const rig = state.rig;
  rig.position.set(0, 0, 0);
  rig.rotation.x = $('up-axis').value === 'z' ? -Math.PI / 2 : 0;
  rig.scale.x = $('mirror').checked ? -1 : 1;
  rig.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rig);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  rig.position.set(-center.x, -box.min.y, -center.z);
  const radius = size.length() / 2;
  camera.near = radius / 100;
  camera.far = radius * 100;
  camera.updateProjectionMatrix();
  controls.target.set(0, size.y * 0.4, 0);
  camera.position.set(1.7, 0.8 + size.y * 0.4, 1.7); // default three-quarter angle
  fitRadius = radius;
  fitCamera();
  if (grid) scene.remove(grid);
  grid = new THREE.GridHelper(radius * 6, 24, 0x3a3f4a, 0x2a2e36);
  scene.add(grid);
}

// ---------- side panel ----------

function renderModelInfo() {
  let tris = 0;
  for (const g of state.groups.values()) tris += g.tris;
  $('model-info').textContent =
    `${state.modelName}: ${Math.round(tris).toLocaleString()} triangles, ${state.groups.size} materials`;
}

function renderMaterialList() {
  const list = $('material-list');
  list.replaceChildren();
  for (const [name, g] of state.groups) {
    const label = document.createElement('label');
    label.className = 'check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = g.livery;
    box.addEventListener('change', () => { g.livery = box.checked; applyMaterials(); });
    const text = document.createElement('span');
    text.textContent = `${name} (${Math.round(g.tris).toLocaleString()} tris)`;
    label.append(box, text);
    list.append(label);
  }
}

function fillUVChannels() {
  const select = $('uv-channel');
  select.replaceChildren();
  const found = new Set();
  for (const g of state.groups.values()) {
    for (const m of g.meshes) {
      for (let c = 0; c < 4; c++) if (m.geometry.getAttribute(uvAttributeName(c))) found.add(c);
    }
  }
  if (!found.size) found.add(0);
  for (const c of [...found].sort()) select.add(new Option(`UV set ${c}`, c));
  state.uvChannel = Math.min(...found);
  select.value = state.uvChannel;
  applyUVSettings();
}

function renderUVInfo() {
  const meshes = liveryMeshes();
  if (!meshes.length) { $('uv-info').textContent = ''; return; }
  const ratio = uvInRangeRatio(meshes, state.uvChannel);
  $('uv-info').textContent = `${(ratio * 100).toFixed(1)}% of livery UVs inside the template square (0 to 1)`;
  $('uv-info').classList.toggle('warn', ratio < 0.98);
}

function renderLiveryInfo() {
  const parts = [`Paint: ${state.liveryName} (${state.liveryCanvas.width}×${state.liveryCanvas.height})`];
  parts.push(state.regions ? `Regions: ${state.regionName}` : 'Regions: none, whole livery uses the base finish');
  $('livery-info').textContent = parts.join('\n');
}

function renderFinishList() {
  const list = $('finish-list');
  for (const r of REGIONS) {
    const row = document.createElement('label');
    row.className = 'row';
    const text = document.createElement('span');
    text.textContent = r.label;
    const select = document.createElement('select');
    for (const [id, f] of Object.entries(FINISHES)) select.add(new Option(f.label, id));
    select.value = state.finishes[r.id];
    select.addEventListener('change', () => { state.finishes[r.id] = select.value; rebuildSurface(); });
    row.append(text, select);
    list.append(row);
  }
}

// ---------- UV view ----------

function drawUVView() {
  const canvas = $('uv-canvas');
  const area = $('main-view');
  const dpr = Math.min(window.devicePixelRatio, 2);
  const size = Math.floor(Math.min(area.clientWidth, area.clientHeight) * dpr);
  if (size <= 0) return;
  canvas.width = canvas.height = size;
  canvas.style.width = canvas.style.height = `${size / dpr}px`;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(state.liveryCanvas, 0, 0, size, size);
  drawUVWireframe(ctx, liveryMeshes(), size, { channel: state.uvChannel, flipV: state.flipV });
}

function setView(view) {
  state.view = view;
  $('viewport').hidden = view !== '3d';
  $('uv-canvas').hidden = view !== 'uv';
  $('drop-hint').hidden = view !== '3d' || Boolean(state.model);
  for (const b of document.querySelectorAll('#tabs button[data-view]')) b.classList.toggle('active', b.dataset.view === view);
  if (view === 'uv') drawUVView(); else resize();
}

// ---------- game window beside the 3D / UV view ----------

const LAYOUT_KEY = 'paint-booth.layout';
const layout = { showGame: false, split: 55, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') };
const saveLayout = () => localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));

function applyLayout() {
  $('game-view').hidden = !layout.showGame;
  $('splitter').hidden = !layout.showGame;
  $('main-view').style.flex = layout.showGame ? `0 0 ${layout.split}%` : '';
  $('toggle-game').classList.toggle('active', layout.showGame);
}

$('toggle-game').addEventListener('click', () => {
  layout.showGame = !layout.showGame;
  saveLayout();
  applyLayout();
});

// Drag the divider; the main view keeps 20% to 80% of the width.
$('splitter').addEventListener('pointerdown', (e) => {
  const splitter = e.currentTarget;
  const box = $('views').getBoundingClientRect();
  splitter.setPointerCapture(e.pointerId);
  splitter.classList.add('dragging');
  document.body.classList.add('resizing');
  const move = (ev) => {
    layout.split = Math.min(80, Math.max(20, ((ev.clientX - box.left) / box.width) * 100));
    $('main-view').style.flex = `0 0 ${layout.split}%`;
  };
  const up = () => {
    splitter.removeEventListener('pointermove', move);
    splitter.removeEventListener('pointerup', up);
    splitter.classList.remove('dragging');
    document.body.classList.remove('resizing');
    saveLayout();
  };
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', up);
});
$('splitter').addEventListener('dblclick', () => {
  layout.split = 55;
  saveLayout();
  applyLayout();
});

// The UV canvas is sized from its pane, so redraw it when the split moves.
new ResizeObserver(() => { if (state.view === 'uv') drawUVView(); }).observe($('main-view'));
applyLayout();

// ---------- file input ----------

// A file handle (from the picker or a drop) lets the watcher see later saves.
async function loadLivery(file, handle) {
  state.liveryCanvas = await decodeImage(file);
  state.liveryName = file.name;
  state.liveryLoaded = true;
  refreshTextures();
  renderLiveryInfo();
  if (handle) await watcher.watch('livery', handle);
  renderShowroom();
}

async function loadRegion(file, handle) {
  state.regionCanvas = await decodeImage(file);
  state.regions = classifyRegions(state.regionCanvas);
  state.regionName = file.name;
  rebuildSurface();
  renderLiveryInfo();
  if (handle) await watcher.watch('region', handle);
  renderShowroom();
}

// Route a file by its name: meshes, region maps, then paint.
async function openFile(file, handle) {
  const name = file.name.toLowerCase();
  try {
    if (/\.(glb|gltf)$/.test(name)) await loadModel(file);
    else if (/region/.test(name)) await loadRegion(file, handle);
    else if (/\.(tga|png|jpe?g|webp)$/.test(name)) await loadLivery(file, handle);
    else throw new Error('unsupported file type');
    setStatus('');
  } catch (err) {
    console.error(err);
    setStatus(`Could not open ${file.name}: ${err.message}`);
  }
}

let statusTimer = 0;
function setStatus(text, ok = false) {
  clearTimeout(statusTimer);
  $('status').textContent = text;
  $('status').hidden = !text;
  $('status').classList.toggle('ok', ok);
  if (ok && text) statusTimer = setTimeout(() => setStatus(''), 4000);
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function bindFileInput(id, handler) {
  $(id).addEventListener('change', async (e) => {
    for (const f of e.target.files) await handler(f);
    e.target.value = '';
  });
}

bindFileInput('file-model', openFile);
bindFileInput('file-livery', (f) => loadLivery(f).catch((err) => setStatus(`Could not open ${f.name}: ${err.message}`)));
bindFileInput('file-region', (f) => loadRegion(f).catch((err) => setStatus(`Could not open ${f.name}: ${err.message}`)));

// Chrome and Edge: open through the file picker to keep a handle for watching.
// Other browsers fall back to a plain file input (no watching).
const IMAGE_TYPES = [{ description: 'Livery images', accept: { 'image/*': ['.tga', '.png', '.jpg', '.jpeg', '.webp'] } }];
function bindOpenButton(id, inputId, load) {
  $(id).addEventListener('click', async () => {
    if (!canPickFiles) return $(inputId).click();
    let handle;
    try {
      [handle] = await window.showOpenFilePicker({ id: 'livery-files', types: IMAGE_TYPES });
    } catch {
      return; // picker cancelled
    }
    const file = await handle.getFile();
    try {
      await load(file, handle);
      setStatus('');
    } catch (err) {
      setStatus(`Could not open ${file.name}: ${err.message}`);
    }
  });
}
bindOpenButton('open-livery', 'file-livery', loadLivery);
bindOpenButton('open-region', 'file-region', loadRegion);

window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
window.addEventListener('dragleave', () => document.body.classList.remove('dragging'));
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  // Handles must be requested before the first await, while the drop is live.
  const items = [...e.dataTransfer.items].filter((i) => i.kind === 'file');
  const handles = items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null));
  const files = items.map((i) => i.getAsFile());
  const pairs = await Promise.all(files.map(async (f, i) => [f, (await handles[i]) || undefined]));
  // Meshes first so the paint lands on the new model's material list.
  pairs.sort(([a], [b]) => /\.(glb|gltf)$/i.test(b.name) - /\.(glb|gltf)$/i.test(a.name));
  for (const [f, h] of pairs) await openFile(f, h?.kind === 'file' ? h : undefined);
});

// ---------- showroom link ----------

const link = new ShowroomLink();
const settings = loadSettings();
let linkState = 'none'; // 'none', 'ready' or 'needs-permission'
let sending = false;

// Saves of the opened livery or region map: refresh the preview, then send.
const watcher = new FileWatcher(async (changed) => {
  for (const [key, file] of changed) {
    try {
      if (key === 'livery') await loadLivery(file);
      else await loadRegion(file);
    } catch (err) {
      return setStatus(`Could not reload ${file.name}: ${err.message}`);
    }
  }
  if (settings.autoSend && linkState === 'ready') await sendToGame();
  else setStatus(`Reloaded ${changed.map(([, f]) => f.name).join(' and ')}`, true);
});

async function sendToGame() {
  if (sending) return;
  if (!state.liveryLoaded) return setStatus('Open a livery first.');
  if (!canWriteFolders) return downloadGameFiles();
  if (linkState !== 'ready') return setStatus('Choose the LMU folder first.');
  sending = true;
  renderShowroom();
  try {
    const { files, backup } = await link.send(state.liveryCanvas, state.regionCanvas);
    await watcher.resync(); // our own write is not a new save
    let msg = `Sent ${files.join(' and ')} to LMU`;
    if (backup) msg += ` (previous files in Backups\\${backup})`;
    if (settings.autoReload && settings.reloadRequest) {
      try {
        await requestReload(settings);
        setStatus(`${msg}, showroom reloaded.`, true);
      } catch (err) {
        setStatus(`${msg}, but the reload request failed: ${err.message}`);
      }
    } else {
      setStatus(`${msg}. Press RELOAD in the showroom.`, true);
    }
  } catch (err) {
    setStatus(`Send failed: ${err.message}`);
  } finally {
    sending = false;
    renderShowroom();
  }
}

// Browsers without folder access: hand over the two files to copy by hand.
function downloadGameFiles() {
  download(new Blob([canvasToTga(state.liveryCanvas)]), 'customskin.tga');
  if (state.regionCanvas) download(new Blob([canvasToTga(state.regionCanvas)]), 'customskin_region.tga');
  setStatus('Copy the downloaded files into UserData\\Liveries, then press RELOAD in the showroom.', true);
}

function renderShowroom() {
  const info = $('folder-info');
  if (!canWriteFolders) info.textContent = 'Writing into the game folder needs Chrome or Edge. Here the files download instead.';
  else if (linkState === 'ready') info.textContent = `LMU folder: ${link.label}`;
  else if (linkState === 'needs-permission') info.textContent = `LMU folder: ${link.label} (needs access again)`;
  else info.textContent = 'LMU folder: not set';
  const choose = $('choose-folder');
  choose.hidden = !canWriteFolders;
  choose.textContent = { ready: 'Change LMU folder', 'needs-permission': 'Reconnect LMU folder' }[linkState] || 'Choose LMU folder';
  $('send').textContent = canWriteFolders ? 'Send to LMU' : 'Download game files';
  $('send').disabled = sending || !state.liveryLoaded || (canWriteFolders && linkState !== 'ready');
  $('auto-send').disabled = !canWriteFolders;
  const watched = watcher.names();
  $('watch-info').textContent = watched.length
    ? `Watching ${watched.join(' and ')} for saves`
    : canPickFiles ? '' : 'Saves are picked up automatically only in Chrome or Edge.';
}

$('choose-folder').addEventListener('click', async () => {
  try {
    if (linkState === 'needs-permission' && (await link.reconnect())) linkState = 'ready';
    else {
      await link.choose();
      linkState = 'ready';
    }
    setStatus(`LMU folder: ${link.label}`, true);
  } catch (err) {
    if (err.name !== 'AbortError') setStatus(`Could not use that folder: ${err.message}`);
  }
  renderShowroom();
});
$('send').addEventListener('click', sendToGame);
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendToGame(); }
});

function bindSetting(id, key, prop = 'value') {
  const el = $(id);
  el[prop] = settings[key];
  el.addEventListener(prop === 'checked' ? 'change' : 'input', () => {
    settings[key] = el[prop];
    saveSettings(settings);
  });
}
bindSetting('auto-send', 'autoSend', 'checked');
bindSetting('auto-reload', 'autoReload', 'checked');
bindSetting('reload-request', 'reloadRequest');
bindSetting('reload-body', 'reloadBody');
if (settings.reloadRequest) $('reload-settings').open = true;

$('test-game').addEventListener('click', async () => {
  $('game-info').textContent = 'Asking LMU...';
  try {
    const s = await gameState();
    $('game-info').textContent = `LMU answered.\n${JSON.stringify(s).slice(0, 240)}`;
  } catch (err) {
    $('game-info').textContent = `No answer from LMU (${err.message}). Is the game running, and is this page served by npm run dev?`;
  }
});
$('test-reload').addEventListener('click', async () => {
  try {
    $('game-info').textContent = `Reload request sent (HTTP ${await requestReload(settings)}).`;
  } catch (err) {
    $('game-info').textContent = `Reload request failed: ${err.message}`;
  }
});

// Game window pane: live capture of the LMU window, cropped to the car.
let stream = null;
const gameView = new GameView({
  video: $('game-video'),
  canvas: $('game-canvas'),
  pane: $('game-view'),
  box: $('crop-box'),
  onModeChange: renderGameTools,
});

function renderGameTools() {
  const live = Boolean(stream);
  $('game-canvas').hidden = !live;
  $('game-empty').hidden = live;
  $('game-tools').hidden = !live;
  $('crop-hint').hidden = !gameView.selecting;
  $('crop').textContent = gameView.selecting ? 'Cancel crop' : gameView.crop ? 'Re-crop' : 'Crop to car';
  $('full-frame').hidden = gameView.selecting || !gameView.crop;
}

async function attachStream(s) {
  stream = s;
  const video = $('game-video');
  video.srcObject = s;
  await video.play();
  s.getVideoTracks()[0]?.addEventListener('ended', stopCapture);
  gameView.start();
  renderGameTools();
}

function stopCapture() {
  gameView.stop();
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $('game-video').srcObject = null;
  renderGameTools();
}

$('capture').addEventListener('click', async () => {
  try {
    await attachStream(await captureWindow());
  } catch (err) {
    if (err.name !== 'NotAllowedError') setStatus(`Capture failed: ${err.message}`);
  }
});
$('stop-capture').addEventListener('click', stopCapture);
$('crop').addEventListener('click', () => (gameView.selecting ? gameView.cancelSelect() : gameView.beginSelect()));
$('full-frame').addEventListener('click', () => gameView.resetCrop());

async function restoreLink() {
  if (canWriteFolders) linkState = await link.restore().catch(() => 'none');
  renderShowroom();
}

// Dev-only hook for browser tests (no native pickers in headless runs).
if (import.meta.env.DEV) {
  window.__booth = {
    async useFolder(dir, label = dir.name) {
      await link.use({ dir, label });
      linkState = 'ready';
      renderShowroom();
    },
    openLivery: (file, handle) => loadLivery(file, handle),
    openRegion: (file, handle) => loadRegion(file, handle),
    send: sendToGame,
    attachStream,
    gameView,
    settings,
  };
}

$('uv-channel').addEventListener('change', (e) => {
  state.uvChannel = Number(e.target.value);
  applyUVSettings();
  renderUVInfo();
});
$('flip-v').addEventListener('change', (e) => { state.flipV = e.target.checked; applyUVSettings(); });
$('up-axis').addEventListener('change', frame);
$('mirror').addEventListener('change', frame);
$('double-sided').addEventListener('change', (e) => {
  liveryMaterial.side = e.target.checked ? THREE.DoubleSide : THREE.FrontSide;
  liveryMaterial.needsUpdate = true;
});
$('export-uv').addEventListener('click', async () => {
  const meshes = liveryMeshes();
  if (!meshes.length) return setStatus('Load a model first.');
  const base = state.modelName.replace(/\.[^.]+$/, '') || 'model';
  download(await exportUVPng(meshes, { channel: state.uvChannel, flipV: state.flipV }), `${base}_uv.png`);
});
$('screenshot').addEventListener('click', () => {
  renderer.render(scene, camera);
  renderer.domElement.toBlob((blob) => download(blob, 'livery_preview.png'), 'image/png');
});
for (const b of document.querySelectorAll('#tabs button[data-view]')) b.addEventListener('click', () => setView(b.dataset.view));

// Files in the local, gitignored models/ folder can be opened by URL:
// /?model=/models/car.glb&livery=/models/customskin.tga&region=/models/customskin_region.tga
async function openFromQuery() {
  const params = new URLSearchParams(location.search);
  for (const key of ['model', 'livery', 'region']) {
    const url = params.get(key);
    if (!url) continue;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const file = new File([await res.blob()], url.split('/').pop());
      if (key === 'model') await loadModel(file);
      else if (key === 'livery') await loadLivery(file);
      else await loadRegion(file);
    } catch (err) {
      setStatus(`Could not open ${url}: ${err.message}`);
    }
  }
}

renderFinishList();
renderLiveryInfo();
refreshTextures();
resize();
restoreLink();
openFromQuery();
