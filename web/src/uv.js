// UV layout drawing: overlay a model's UV wireframe on the livery, or export
// it as a transparent PNG to line up against the official template in an editor.
import { Vector3 } from 'three';
import { makeCanvas } from './livery.js';

const UV_ATTR = ['uv', 'uv1', 'uv2', 'uv3'];

export function uvAttributeName(channel) {
  return UV_ATTR[channel] || 'uv';
}

// Stroke every triangle of the given meshes into ctx at size x size pixels.
export function drawUVWireframe(ctx, meshes, size, { channel = 0, flipV = false, color = '#ff2bd6', width = 1 } = {}) {
  const attr = uvAttributeName(channel);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const uv = geo.getAttribute(attr);
    if (!uv) continue;
    const index = geo.index;
    const count = index ? index.count : uv.count;
    const at = (i) => (index ? index.getX(i) : i);
    const px = (k) => uv.getX(k) * size;
    const py = (k) => (flipV ? 1 - uv.getY(k) : uv.getY(k)) * size;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = at(i), b = at(i + 1), c = at(i + 2);
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
      ctx.lineTo(px(c), py(c));
      ctx.closePath();
    }
  }
  ctx.stroke();
  ctx.restore();
}

// Fraction of UV vertices inside [0,1]². A mesh that matches an LMU template
// should sit almost entirely inside; tiling or out-of-range UVs mean it does not.
export function uvInRangeRatio(meshes, channel = 0) {
  const attr = uvAttributeName(channel);
  let inside = 0, total = 0;
  for (const mesh of meshes) {
    const uv = mesh.geometry.getAttribute(attr);
    if (!uv) continue;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      if (u >= -0.001 && u <= 1.001 && v >= -0.001 && v <= 1.001) inside++;
      total++;
    }
  }
  return total ? inside / total : 0;
}

// Metres of surface per UV unit, from total world area over total UV area,
// for sizing tiled detail such as the carbon weave at real-world scale.
export function uvWorldScale(meshes, channel = 0) {
  const attr = uvAttributeName(channel);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let world = 0, uvArea = 0;
  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute(attr);
    if (!pos || !uv) continue;
    mesh.updateWorldMatrix(true, false);
    const index = geo.index;
    const count = index ? index.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      const i0 = index ? index.getX(t) : t;
      const i1 = index ? index.getX(t + 1) : t + 1;
      const i2 = index ? index.getX(t + 2) : t + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
      world += b.sub(a).cross(c.sub(a)).length() / 2;
      const u0 = uv.getX(i0), v0 = uv.getY(i0);
      uvArea += Math.abs((uv.getX(i1) - u0) * (uv.getY(i2) - v0) - (uv.getX(i2) - u0) * (uv.getY(i1) - v0)) / 2;
    }
  }
  return uvArea > 0 && world > 0 ? Math.sqrt(world / uvArea) : 1;
}

export function exportUVPng(meshes, opts, size = 4096) {
  const canvas = makeCanvas(size, size);
  drawUVWireframe(canvas.getContext('2d'), meshes, size, { ...opts, color: '#000', width: 1 });
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
