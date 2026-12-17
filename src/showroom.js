// Showroom link: write the livery into the game's custom livery slot
// (UserData\Liveries), watch the source files for saves, and ask the game to
// reload through its local REST API (proxied by the dev server at /lmu).
import { kvGet, kvSet } from './store.js';
import { canvasToTga } from './tga.js';

export const SKIN_FILE = 'customskin.tga';
export const REGION_FILE = 'customskin_region.tga';
const BACKUPS_TO_KEEP = 5;
const SETTINGS_KEY = 'paint-booth.showroom';

export const canWriteFolders = typeof window.showDirectoryPicker === 'function';
export const canPickFiles = typeof window.showOpenFilePicker === 'function';

export function loadSettings() {
  const defaults = { autoSend: false, autoReload: true, reloadRequest: '', reloadBody: '' };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// ---------- game folder ----------

async function child(dir, name) {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

// Accept the install folder, its UserData folder or UserData\Liveries itself.
async function resolveLiveries(picked) {
  const name = picked.name.toLowerCase();
  if (name === 'liveries') return { dir: picked, label: picked.name };
  if (name === 'userdata') {
    return { dir: await picked.getDirectoryHandle('Liveries', { create: true }), label: 'UserData\\Liveries' };
  }
  const userData = await child(picked, 'UserData');
  if (userData) {
    return {
      dir: await userData.getDirectoryHandle('Liveries', { create: true }),
      label: `${picked.name}\\UserData\\Liveries`,
    };
  }
  throw new Error('no UserData folder there. Pick the Le Mans Ultimate install folder or UserData\\Liveries.');
}

async function writeFile(dir, name, data) {
  const handle = await dir.getFileHandle(name, { create: true });
  const out = await handle.createWritable(); // swap file, replaced on close
  await out.write(data);
  await out.close();
}

async function fileOrNull(dir, name) {
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

export class ShowroomLink {
  constructor() {
    this.dir = null;
    this.label = '';
    this.backedUp = false;
  }

  // 'ready', 'needs-permission' (a click must call reconnect) or 'none'.
  async restore() {
    const saved = await kvGet('liveries-dir').catch(() => null);
    if (!saved) return 'none';
    this.dir = saved.dir;
    this.label = saved.label;
    const permission = await this.dir.queryPermission({ mode: 'readwrite' });
    return permission === 'granted' ? 'ready' : 'needs-permission';
  }

  async reconnect() {
    return (await this.dir.requestPermission({ mode: 'readwrite' })) === 'granted';
  }

  async choose() {
    const picked = await window.showDirectoryPicker({ id: 'lmu-folder', mode: 'readwrite' });
    await this.use(await resolveLiveries(picked));
  }

  async use({ dir, label }) {
    this.dir = dir;
    this.label = label;
    this.backedUp = false;
    await kvSet('liveries-dir', { dir, label });
  }

  // Writes customskin.tga, and customskin_region.tga when a region map is
  // loaded (otherwise the game keeps its current one). The first send of a
  // session copies the files already there to Backups\<UTC time>.
  async send(liveryCanvas, regionCanvas) {
    if (!this.dir) throw new Error('choose the LMU folder first');
    const files = [[SKIN_FILE, canvasToTga(liveryCanvas)]];
    if (regionCanvas) files.push([REGION_FILE, canvasToTga(regionCanvas)]);
    let backup = null;
    if (!this.backedUp) {
      backup = await this.backup();
      this.backedUp = true;
    }
    for (const [name, bytes] of files) await writeFile(this.dir, name, bytes);
    return { files: files.map(([name]) => name), backup };
  }

  async backup() {
    const existing = [];
    for (const name of [SKIN_FILE, REGION_FILE]) {
      const file = await fileOrNull(this.dir, name);
      if (file) existing.push([name, file]);
    }
    if (!existing.length) return null;
    const backups = await this.dir.getDirectoryHandle('Backups', { create: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
    const target = await backups.getDirectoryHandle(stamp, { create: true });
    for (const [name, file] of existing) await writeFile(target, name, file);
    const names = [];
    for await (const [name, handle] of backups.entries()) if (handle.kind === 'directory') names.push(name);
    names.sort();
    for (const old of names.slice(0, Math.max(0, names.length - BACKUPS_TO_KEEP))) {
      await backups.removeEntry(old, { recursive: true });
    }
    return stamp;
  }
}

// ---------- game REST API (dev server proxies /lmu to localhost:6397) ----------

export async function gameState() {
  const res = await fetch('/lmu/rest/sessions/GetGameState', { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// reloadRequest looks like "POST /rest/some/path". The endpoint is not
// documented by Studio 397; see docs/showroom-link.md for how to find it.
export async function requestReload({ reloadRequest, reloadBody }) {
  const match = /^\s*(GET|POST|PUT|PATCH)\s+(\/\S*)\s*$/i.exec(reloadRequest || '');
  if (!match) throw new Error('reload request must look like "POST /rest/..."');
  const [, method, path] = match;
  const body = reloadBody?.trim() || undefined;
  const res = await fetch(`/lmu${path}`, {
    method: method.toUpperCase(),
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.status;
}

// ---------- source file watcher ----------

// Polls file handles; reports a file once its size and time have been the same
// on two polls in a row, so a save still being written is not read half-done.
export class FileWatcher {
  constructor(onChange, interval = 1000) {
    this.onChange = onChange;
    this.entries = new Map();
    this.busy = false;
    this.timer = setInterval(() => this.tick(), interval);
  }

  async watch(key, handle) {
    this.entries.set(key, { handle, stamp: await stampOf(handle), pending: null });
  }

  unwatch(key) {
    this.entries.delete(key);
  }

  names() {
    return [...this.entries.values()].map((e) => e.handle.name);
  }

  // After the app writes files itself, take the current state as seen.
  async resync() {
    for (const e of this.entries.values()) {
      e.stamp = await stampOf(e.handle);
      e.pending = null;
    }
  }

  async tick() {
    if (this.busy || !this.entries.size) return;
    this.busy = true;
    try {
      const changed = [];
      for (const [key, e] of this.entries) {
        const stamp = await stampOf(e.handle);
        if (stamp === 'missing') continue; // mid-save delete; wait for the new file
        if (stamp === e.stamp) { e.pending = null; continue; }
        if (e.pending === stamp) {
          e.stamp = stamp;
          e.pending = null;
          changed.push([key, await e.handle.getFile()]);
        } else {
          e.pending = stamp;
        }
      }
      if (changed.length) await this.onChange(changed);
    } catch (err) {
      console.error(err);
    } finally {
      this.busy = false;
    }
  }
}

async function stampOf(handle) {
  try {
    const f = await handle.getFile();
    return `${f.lastModified}:${f.size}`;
  } catch {
    return 'missing';
  }
}

// ---------- game window capture ----------

export async function captureWindow(video) {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
  video.srcObject = stream;
  await video.play();
  return stream;
}
