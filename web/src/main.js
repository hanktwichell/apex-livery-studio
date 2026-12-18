// Apex Livery Studio: 3D preview of a livery on a local car mesh (.glb), plus the
// showroom link that writes the livery into LMU and shows the game window.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  FINISHES, REGIONS, decodeImage, canvasTexture, classifyRegions,
  buildSurfaceTexture, carbonWeaveTexture, checkerCanvas,
} from './livery.js';
import { drawUVWireframe, uvInRangeRatio, exportUVPng, uvAttributeName, uvWorldScale } from './uv.js';
import { canvasToTga } from './tga.js';
import { GameView } from './gameview.js';
import { Lighting, TIME_PRESETS, WEATHER, formatClock } from './lighting.js';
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
scene.add(state.rig);
const lighting = new Lighting(renderer, scene);

const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
camera.position.set(6, 2.5, 6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const liveryMaterial = new THREE.MeshPhysicalMaterial({
  metalness: 1, roughness: 1, clearcoat: 1, clearcoatRoughness: 0.06,
});
let surfaceTexture = buildSurfaceTexture(null, state.finishes);

// Carbon: black under the clearcoat wherever the surface map's alpha marks
// the Carbon finish. LMU draws its own weave, so the twill below is off
// (carbonDetail 0) until it can be matched to the game's. With it on, it is
// tiled at real scale: one twill repeat, four 3K tows, is about 10 mm.
const WEAVE_REPEAT_M = 0.01;
const carbon = {
  carbonWeave: { value: carbonWeaveTexture() },
  carbonRepeat: { value: 100 },
  carbonColor: { value: new THREE.Color(0x000000) },
  carbonDetail: { value: 0 },
};
liveryMaterial.onBeforeCompile = (shader) => {
  Object.assign(shader.uniforms, carbon);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
uniform sampler2D carbonWeave;
uniform float carbonRepeat;
uniform vec3 carbonColor;
uniform float carbonDetail;
mat3 carbonFrame( vec3 eyePos, vec3 n, vec2 uv ) {
  vec3 q0 = dFdx( eyePos ), q1 = dFdy( eyePos );
  vec2 st0 = dFdx( uv ), st1 = dFdy( uv );
  vec3 q1perp = cross( q1, n ), q0perp = cross( n, q0 );
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max( dot( T, T ), dot( B, B ) );
  float scale = det == 0.0 ? 0.0 : inversesqrt( det );
  return mat3( T * scale, B * scale, n );
}`)
    .replace('#include <map_fragment>', `#include <map_fragment>
float carbonMask = 0.0;
vec4 carbonTexel = vec4( 0.5, 0.5, 0.5, 1.0 );
vec2 carbonUv = vec2( 0.0 );
#ifdef USE_METALNESSMAP
  carbonMask = texture2D( metalnessMap, vMetalnessMapUv ).a;
  carbonUv = vMetalnessMapUv * carbonRepeat;
  carbonTexel = texture2D( carbonWeave, carbonUv );
#endif
diffuseColor.rgb = mix( diffuseColor.rgb, carbonColor * mix( 1.0, carbonTexel.b * 2.0, carbonDetail ), carbonMask );`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#ifdef USE_METALNESSMAP
{
  vec3 carbonN = vec3( carbonTexel.xy * 2.0 - 1.0, 0.0 );
  carbonN.z = sqrt( saturate( 1.0 - dot( carbonN.xy, carbonN.xy ) ) );
  mat3 carbonTbn = carbonFrame( - vViewPosition, normal, carbonUv );
  #ifdef DOUBLE_SIDED
    carbonTbn[ 0 ] *= faceDirection;
    carbonTbn[ 1 ] *= faceDirection;
  #endif
  normal = normalize( mix( normal, carbonTbn * carbonN, carbonMask * carbonDetail ) );
}
#endif`);
};

function updateWeaveScale() {
  const meshes = liveryMeshes();
  if (meshes.length) carbon.carbonRepeat.value = uvWorldScale(meshes, state.uvChannel) / WEAVE_REPEAT_M;
}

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
  lighting.autoExpose(camera);
  renderer.render(scene, camera);
});

// ---------- textures ----------

// Re-upload paint and surface maps (after a new livery, region map or finish).
function refreshTextures() {
  const oldMap = liveryMaterial.map;
  const oldSurf = liveryMaterial.metalnessMap;
  liveryMaterial.map = canvasTexture(state.liveryCanvas, { color: true });
  liveryMaterial.metalnessMap = liveryMaterial.roughnessMap = liveryMaterial.clearcoatMap = surfaceTexture;
  oldMap?.dispose();
  if (oldSurf !== surfaceTexture) oldSurf?.dispose();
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
  surfaceTexture = buildSurfaceTexture(state.regions, state.finishes);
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
  state.model.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  state.rig.add(state.model);
  collectGroups();
  fillUVChannels();
  applyMaterials();
  frame();
  renderModelInfo();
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
  updateWeaveScale();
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
  lighting.fit(radius, controls.target, size);
}

// ---------- side panel ----------

function renderModelInfo() {
  let tris = 0;
  for (const g of state.groups.values()) tris += g.tris;
  $('model-info').textContent =
    `${state.modelName}\n${Math.round(tris).toLocaleString()} tris, ${state.groups.size} materials`;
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
  for (const c of [...found].sort()) select.add(new Option(`UV${c}`, c));
  state.uvChannel = Math.min(...found);
  select.value = state.uvChannel;
  applyUVSettings();
}

function renderUVInfo() {
  const meshes = liveryMeshes();
  if (!meshes.length) { $('uv-info').textContent = ''; return; }
  const ratio = uvInRangeRatio(meshes, state.uvChannel);
  $('uv-info').textContent = `In 0-1 Space: ${(ratio * 100).toFixed(1)}%`;
  $('uv-info').classList.toggle('warn', ratio < 0.98);
}

function renderLiveryInfo() {
  const { width, height } = state.liveryCanvas;
  $('livery-info').textContent = [
    state.liveryLoaded ? `Livery: ${state.liveryName} (${width} × ${height})` : 'Livery: None',
    `Region Map: ${state.regions ? state.regionName : 'None'}`,
  ].join('\n');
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
    else throw new Error('it is not a supported file type');
    setStatus('');
  } catch (err) {
    console.error(err);
    setStatus(`Could not open "${file.name}" because ${because(err)}.`);
  }
}

// "Could not X because <reason>." with the reason as a lower-case clause.
function because(err) {
  const msg = String(err?.message || err || 'of an unknown error').replace(/\.$/, '');
  return /^[A-Z][a-z]/.test(msg) ? msg[0].toLowerCase() + msg.slice(1) : msg;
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
bindFileInput('file-livery', (f) => loadLivery(f).catch((err) => setStatus(`Could not open "${f.name}" because ${because(err)}.`)));
bindFileInput('file-region', (f) => loadRegion(f).catch((err) => setStatus(`Could not open "${f.name}" because ${because(err)}.`)));
$('open-model').addEventListener('click', () => $('file-model').click());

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
      setStatus(`Could not open "${file.name}" because ${because(err)}.`);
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
      return setStatus(`Could not update "${file.name}" because ${because(err)}.`);
    }
  }
  if (settings.autoSend && linkState === 'ready') await sendToGame();
  else setStatus(`Updated ${changed.map(([, f]) => f.name).join(', ')}`, true);
});

async function sendToGame() {
  if (sending) return;
  if (!state.liveryLoaded) return setStatus('Could not send to LMU because no livery is open.');
  if (!canWriteFolders) return downloadGameFiles();
  if (linkState !== 'ready') return setStatus('Could not send to LMU because no LMU folder is set.');
  sending = true;
  renderShowroom();
  try {
    const { files, backup } = await link.send(state.liveryCanvas, state.regionCanvas);
    await watcher.resync(); // our own write is not a new save
    const msg = backup ? `Sent to LMU (backup: Backups\\${backup})` : 'Sent to LMU';
    if (settings.autoReload && settings.reloadRequest) {
      try {
        await requestReload(settings);
        setStatus(`${msg}, reloaded`, true);
      } catch (err) {
        setStatus(`${msg}. Could not reload because ${because(err)}.`);
      }
    } else {
      setStatus(msg, true);
    }
  } catch (err) {
    setStatus(`Could not send to LMU because ${because(err)}.`);
  } finally {
    sending = false;
    renderShowroom();
  }
}

// Browsers without folder access: hand over the two files to copy by hand.
function downloadGameFiles() {
  download(new Blob([canvasToTga(state.liveryCanvas)]), 'customskin.tga');
  if (state.regionCanvas) download(new Blob([canvasToTga(state.regionCanvas)]), 'customskin_region.tga');
  setStatus(state.regionCanvas ? 'Downloaded customskin.tga, customskin_region.tga' : 'Downloaded customskin.tga', true);
}

function renderShowroom() {
  const info = $('folder-info');
  if (!canWriteFolders) info.textContent = 'LMU Folder: Not Available';
  else if (linkState === 'ready') info.textContent = `LMU Folder: ${link.label}`;
  else if (linkState === 'needs-permission') info.textContent = `LMU Folder: ${link.label} (Disconnected)`;
  else info.textContent = 'LMU Folder: None';
  const choose = $('choose-folder');
  choose.hidden = !canWriteFolders;
  choose.textContent = linkState === 'needs-permission' ? 'Reconnect LMU Folder' : 'Set LMU Folder...';
  $('send').textContent = canWriteFolders ? 'Send to LMU' : 'Download Game Files';
  $('send').disabled = sending || !state.liveryLoaded || (canWriteFolders && linkState !== 'ready');
  $('auto-send').disabled = !canWriteFolders;
  const watched = watcher.names();
  $('watch-info').textContent = watched.length ? `Watching: ${watched.join(', ')}` : '';
}

$('choose-folder').addEventListener('click', async () => {
  try {
    if (linkState === 'needs-permission' && (await link.reconnect())) linkState = 'ready';
    else {
      await link.choose();
      linkState = 'ready';
    }
  } catch (err) {
    if (err.name !== 'AbortError') setStatus(`Could not use the folder because ${because(err)}.`);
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
  $('game-info').textContent = 'Connecting...';
  try {
    await gameState();
    $('game-info').textContent = 'Connected';
  } catch (err) {
    $('game-info').textContent = `Could not connect to LMU because ${because(err)}.`;
  }
});
$('test-reload').addEventListener('click', async () => {
  try {
    $('game-info').textContent = `Reloaded (HTTP ${await requestReload(settings)})`;
  } catch (err) {
    $('game-info').textContent = `Could not reload because ${because(err)}.`;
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
  $('capture').hidden = live;
  $('game-tools').hidden = !live;
  $('crop').textContent = gameView.selecting ? 'Cancel' : 'Crop';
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
    if (err.name !== 'NotAllowedError') setStatus(`Could not capture the game window because ${because(err)}.`);
  }
});
$('stop-capture').addEventListener('click', stopCapture);
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'c' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, select, textarea') || !stream || $('game-view').hidden) return;
  if (gameView.selecting) gameView.cancelSelect();
  else gameView.beginSelect();
});

// ---------- lighting panel ----------

const presetSelect = $('light-preset');
presetSelect.add(new Option('Custom', ''));
for (const p of TIME_PRESETS) presetSelect.add(new Option(`${p.label} (${formatClock(p.time)})`, p.time));
for (const w of WEATHER) $('light-weather').add(new Option(w.label, w.id));

function renderLighting() {
  const s = lighting.settings;
  $('light-mode').value = s.mode;
  $('track-controls').hidden = s.mode !== 'track';
  $('light-time').value = s.time;
  $('time-out').textContent = formatClock(s.time);
  const preset = TIME_PRESETS.find((p) => Math.abs(p.time - s.time) < 0.01);
  presetSelect.value = preset ? String(preset.time) : '';
  $('light-heading').value = s.heading;
  $('heading-out').textContent = `${Math.round(s.heading)}°`;
  $('light-weather').value = s.weather;
  $('light-exposure').value = s.exposure;
  $('exposure-out').textContent = `${s.exposure >= 0 ? '+' : ''}${s.exposure.toFixed(2)}`;
}

function setLighting(patch) {
  lighting.update(patch);
  renderLighting();
}

$('light-mode').addEventListener('change', (e) => setLighting({ mode: e.target.value }));
presetSelect.addEventListener('change', (e) => { if (e.target.value) setLighting({ time: Number(e.target.value) }); });
$('light-time').addEventListener('input', (e) => setLighting({ time: Number(e.target.value) }));
$('light-heading').addEventListener('input', (e) => setLighting({ heading: Number(e.target.value) }));
$('light-weather').addEventListener('change', (e) => setLighting({ weather: e.target.value }));
$('light-exposure').addEventListener('input', (e) => setLighting({ exposure: Number(e.target.value) }));
$('light-exposure').addEventListener('dblclick', () => setLighting({ exposure: 0 }));
renderLighting();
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
    lighting,
    camera,
    settings,
  };
}

$('uv-channel').addEventListener('change', (e) => {
  state.uvChannel = Number(e.target.value);
  applyUVSettings();
  updateWeaveScale();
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
  if (!meshes.length) return setStatus('Could not export the UV layout because no model is open.');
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
      setStatus(`Could not open "${url}" because ${because(err)}.`);
    }
  }
}

renderFinishList();
renderLiveryInfo();
refreshTextures();
resize();
restoreLink();
openFromQuery();
