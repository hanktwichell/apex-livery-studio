// Game window pane: draws the captured LMU window into a canvas, cropped to a
// box the user drags around the car. The crop is stored normalised to the
// captured frame, so it survives pane resizes and window size changes.
const CROP_KEY = 'paint-booth.game-crop';
const FULL = { x: 0, y: 0, w: 1, h: 1 };
const PAD = 8; // matches #game-view padding

function loadCrop() {
  try {
    const c = JSON.parse(localStorage.getItem(CROP_KEY));
    return c && c.w > 0 && c.h > 0 ? c : null;
  } catch {
    return null;
  }
}

export class GameView {
  constructor({ video, canvas, pane, box, onModeChange }) {
    Object.assign(this, { video, canvas, pane, box, onModeChange });
    this.crop = loadCrop();
    this.selecting = false;
    this.running = false;
    this.drag = null;
    canvas.addEventListener('pointerdown', (e) => this.dragStart(e));
    canvas.addEventListener('pointermove', (e) => this.dragMove(e));
    canvas.addEventListener('pointerup', (e) => this.dragEnd(e));
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.selecting) this.cancelSelect(); });
    new ResizeObserver(() => this.draw()).observe(pane);
  }

  start() {
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.draw();
      requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    this.cancelSelect();
  }

  // ---------- crop selection ----------

  beginSelect() {
    this.selecting = true;
    this.canvas.classList.add('selecting');
    this.draw();
    this.onModeChange?.();
  }

  cancelSelect() {
    this.selecting = false;
    this.drag = null;
    this.box.hidden = true;
    this.canvas.classList.remove('selecting');
    this.draw();
    this.onModeChange?.();
  }

  resetCrop() {
    this.crop = null;
    localStorage.removeItem(CROP_KEY);
    this.draw();
    this.onModeChange?.();
  }

  // While selecting, the canvas shows the full frame, so canvas-relative
  // coordinates are frame-relative.
  toFrame(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  }

  dragStart(e) {
    if (!this.selecting) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.drag = { from: this.toFrame(e), to: this.toFrame(e) };
    this.showBox();
  }

  dragMove(e) {
    if (!this.drag) return;
    this.drag.to = this.toFrame(e);
    this.showBox();
  }

  dragEnd(e) {
    if (!this.drag) return;
    this.drag.to = this.toFrame(e);
    const rect = this.dragRect();
    this.drag = null;
    if (rect.w < 0.02 || rect.h < 0.02) return this.showBox(); // a click, not a box
    this.crop = rect;
    localStorage.setItem(CROP_KEY, JSON.stringify(rect));
    this.cancelSelect();
  }

  dragRect() {
    const { from, to } = this.drag;
    return {
      x: Math.min(from.x, to.x),
      y: Math.min(from.y, to.y),
      w: Math.abs(to.x - from.x),
      h: Math.abs(to.y - from.y),
    };
  }

  showBox() {
    if (!this.drag) { this.box.hidden = true; return; }
    const r = this.dragRect();
    const c = this.canvas.getBoundingClientRect();
    const p = this.pane.getBoundingClientRect();
    Object.assign(this.box.style, {
      left: `${c.left - p.left + r.x * c.width}px`,
      top: `${c.top - p.top + r.y * c.height}px`,
      width: `${r.w * c.width}px`,
      height: `${r.h * c.height}px`,
    });
    this.box.hidden = false;
  }

  // ---------- drawing ----------

  draw() {
    const { videoWidth: vw, videoHeight: vh } = this.video;
    const availW = this.pane.clientWidth - PAD * 2;
    const availH = this.pane.clientHeight - PAD * 2;
    if (!this.running || !vw || !vh || availW <= 0 || availH <= 0) return;
    const c = this.selecting || !this.crop ? FULL : this.crop;
    const sw = c.w * vw;
    const sh = c.h * vh;
    const scale = Math.min(availW / sw, availH / sh);
    const cssW = Math.max(1, Math.floor(sw * scale));
    const cssH = Math.max(1, Math.floor(sh * scale));
    const dpr = Math.min(window.devicePixelRatio, 2);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    const canvas = this.canvas;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      if (this.drag) this.showBox();
    }
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.video, c.x * vw, c.y * vh, sw, sh, 0, 0, w, h);
  }
}
