// CPU reference path tracer (spectral, 12 bands). It is the ground truth the GLSL tracer
// mirrors, and it runs the unit tests and the README case study in Node.
import { NB } from './spectra.js';
import { outsideRadiance, glassAngular } from './sky.js';

const EPS = 1e-4;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Closest hit. Returns {t, n, R, kind} with kind: 'surf' | 'window' | 'lum' ; n faces the ray origin.
export function intersect(sc, o, d) {
  let best = { t: Infinity, n: null, R: null, kind: null, lum: -1 };
  // room shell (ray starts inside): exit distance per axis
  const dims = [sc.W, sc.H, sc.D];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) continue;
    const plane = d[a] > 0 ? dims[a] : 0;
    const t = (plane - o[a]) / d[a];
    if (t > EPS && t < best.t) {
      const n = [0, 0, 0]; n[a] = d[a] > 0 ? -1 : 1;
      best = { t, n, R: null, kind: 'shell', axis: a, side: d[a] > 0 ? 1 : 0 };
    }
  }
  if (best.kind === 'shell') {
    const h = [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t];
    if (best.axis === 2 && best.side === 0) {
      const w = sc.win;
      if (h[0] > w.x0 && h[0] < w.x1 && h[1] > w.y0 && h[1] < w.y1) best.kind = 'window';
      else best.R = sc.wallR;
    } else if (best.axis === 1) {
      if (best.side === 1) {
        best.R = sc.ceilR;
        for (let i = 0; i < sc.lums.length; i++) {
          const L = sc.lums[i];
          if (h[0] > L.x0 && h[0] < L.x1 && h[2] > L.z0 && h[2] < L.z1) { best.kind = 'lum'; best.lum = i; best.R = sc.lumR; }
        }
      } else best.R = sc.floorR;
    } else best.R = sc.wallR;
    if (best.kind === 'shell') best.kind = 'surf';
  }
  for (const b of sc.boxes) {
    let t0 = -Infinity, t1 = Infinity, ax = -1, sg = 0;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-12) { if (o[a] < b.min[a] || o[a] > b.max[a]) { t0 = Infinity; break; } continue; }
      let ta = (b.min[a] - o[a]) / d[a], tb = (b.max[a] - o[a]) / d[a];
      let s = -1; if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; s = 1; }
      if (ta > t0) { t0 = ta; ax = a; sg = s; }
      if (tb < t1) t1 = tb;
    }
    if (t0 <= t1 && t0 > EPS && t0 < best.t) {
      const n = [0, 0, 0]; n[ax] = sg; // entering face normal points against travel
      best = { t: t0, n, R: b.R, kind: 'surf' };
    }
  }
  for (const c of sc.cylinders) {
    const ox = o[0] - c.x, oz = o[2] - c.z;
    const A = d[0] * d[0] + d[2] * d[2]; if (A < 1e-12) continue;
    const B = ox * d[0] + oz * d[2], C = ox * ox + oz * oz - c.r * c.r;
    const disc = B * B - A * C; if (disc < 0) continue;
    const t = (-B - Math.sqrt(disc)) / A;
    if (t > EPS && t < best.t) {
      const y = o[1] + d[1] * t;
      if (y > c.y0 && y < c.y1) {
        const n = [(ox + d[0] * t) / c.r, 0, (oz + d[2] * t) / c.r];
        best = { t, n, R: c.R, kind: 'surf' };
      }
    }
  }
  return best;
}

export function visible(sc, p, q) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const dist = Math.hypot(d[0], d[1], d[2]);
  d[0] /= dist; d[1] /= dist; d[2] /= dist;
  const h = intersect(sc, p, d);
  return h.t > dist - 2e-3;
}

// Can the sun (direction s, pointing to the sun) reach p through the window?
export function sunVisible(sc, p, s) {
  if (s[2] >= 0) return false;
  const h = intersect(sc, p, s);
  return h.kind === 'window';
}

function uniformSphere(r) {
  const z = 1 - 2 * r(), phi = 2 * Math.PI * r(), s = Math.sqrt(Math.max(0, 1 - z * z));
  return [s * Math.cos(phi), z, s * Math.sin(phi)];
}
function cosineHemisphere(n, r) {
  const u = r(), v = r(), rad = Math.sqrt(u), phi = 2 * Math.PI * v;
  const x = rad * Math.cos(phi), y = rad * Math.sin(phi), z = Math.sqrt(Math.max(0, 1 - u));
  const t = Math.abs(n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
  let b1 = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  const l = Math.hypot(...b1); b1 = b1.map(v => v / l);
  const b2 = [n[1] * b1[2] - n[2] * b1[1], n[2] * b1[0] - n[0] * b1[2], n[0] * b1[1] - n[1] * b1[0]];
  return [x * b1[0] + y * b2[0] + z * n[0], x * b1[1] + y * b2[1] + z * n[1], x * b1[2] + y * b2[2] + z * n[2]];
}

// Light arriving through the window along d (into the window), after the glass.
function windowRadiance(sc, day, d, out) {
  if (!day || (sc.test && sc.test.blackWindow)) { out.fill(0); return out; }
  if (day.curtainTau > 0) { for (let b = 0; b < NB; b++) out[b] = day.curtainL[b]; return out; }
  outsideRadiance(day, d, out);
  const g = glassAngular(-d[2]);
  for (let b = 0; b < NB; b++) out[b] *= day.glassT[b] * g;
  return out;
}

// Direct light at surface point x (normal n): luminaires + sun. Adds into acc with weight thr*R/pi.
function directAtSurface(sc, day, lumScale, x, n, R, thr, acc, r) {
  for (const L of sc.lums) {
    if (lumScale === 0) break;
    const q = [L.x0 + (L.x1 - L.x0) * r(), L.y - 1e-4, L.z0 + (L.z1 - L.z0) * r()];
    const v = [q[0] - x[0], q[1] - x[1], q[2] - x[2]]; const d2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    const dl = Math.sqrt(d2); const w = [v[0] / dl, v[1] / dl, v[2] / dl];
    const cx = n[0] * w[0] + n[1] * w[1] + n[2] * w[2], cl = w[1]; // luminaire normal is -y
    if (cx <= 0 || cl <= 0) continue;
    if (!visible(sc, x, q)) continue;
    const g = lumScale * cx * cl * L.area / d2 / Math.PI;
    for (let b = 0; b < NB; b++) acc[b] += thr[b] * R[b] * L.Le[b] * g;
  }
  if (day && day.up && day.curtainTau === 0 && !(sc.test && sc.test.blackWindow)) {
    const s = day.sunDir, c = n[0] * s[0] + n[1] * s[1] + n[2] * s[2];
    if (c > 0 && sunVisible(sc, x, s)) {
      const g = c * glassAngular(-s[2]) / Math.PI;
      for (let b = 0; b < NB; b++) acc[b] += thr[b] * R[b] * day.dni[b] * day.glassT[b] * g;
    }
  }
}

// Radiance carried back along -d by a path starting at o (luminaire/sun NEE already done at o).
function tracePath(sc, day, lumScale, o, d, r, acc) {
  const maxDepth = sc.maxDepth || 8;
  const thr = new Array(NB).fill(1); const tmp = new Array(NB);
  let p = o, dir = d;
  for (let depth = 0; depth < maxDepth; depth++) {
    const h = intersect(sc, p, dir);
    if (h.kind === 'window') { windowRadiance(sc, day, dir, tmp); for (let b = 0; b < NB; b++) acc[b] += thr[b] * tmp[b]; return; }
    const x = [p[0] + dir[0] * h.t, p[1] + dir[1] * h.t, p[2] + dir[2] * h.t];
    const R = sc.test && sc.test.albedo != null ? sc.test.albedoArr : h.R;
    if (sc.test && sc.test.wallEmit) for (let b = 0; b < NB; b++) acc[b] += thr[b] * sc.test.wallEmit;
    directAtSurface(sc, day, lumScale, x, h.n, R, thr, acc, r);
    let m = 0; for (let b = 0; b < NB; b++) { thr[b] *= R[b]; m = Math.max(m, thr[b]); }
    if (depth >= 3) { const q = Math.min(0.95, m); if (r() > q) return; for (let b = 0; b < NB; b++) thr[b] /= q; }
    if (m === 0) return;
    dir = cosineHemisphere(h.n, r); p = x;
  }
}

// Scalar irradiance (fluence rate, W/m^2 per band) at a point in air: integral of L over 4*pi.
export function fluenceRate(sc, day, lumScale, pos, nPaths, seed = 1) {
  const r = mulberry32(seed);
  const acc = new Array(NB).fill(0);
  for (let i = 0; i < nPaths; i++) {
    // NEE for luminaires at the sensor (no cosine at a spherical receiver)
    for (const L of sc.lums) {
      if (lumScale === 0) break;
      const q = [L.x0 + (L.x1 - L.x0) * r(), L.y - 1e-4, L.z0 + (L.z1 - L.z0) * r()];
      const v = [q[0] - pos[0], q[1] - pos[1], q[2] - pos[2]]; const d2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      const cl = v[1] / Math.sqrt(d2);
      if (cl <= 0 || !visible(sc, pos, q)) continue;
      for (let b = 0; b < NB; b++) acc[b] += lumScale * L.Le[b] * cl * L.area / d2;
    }
    const d = uniformSphere(r);
    const s = new Array(NB).fill(0);
    tracePath(sc, day, lumScale, pos, d, r, s);
    for (let b = 0; b < NB; b++) acc[b] += 4 * Math.PI * s[b];
  }
  const E = acc.map(v => v / nPaths);
  if (day && day.up && day.curtainTau === 0 && !(sc.test && sc.test.blackWindow) && sunVisible(sc, pos, day.sunDir)) {
    const g = glassAngular(-day.sunDir[2]);
    for (let b = 0; b < NB; b++) E[b] += day.dni[b] * day.glassT[b] * g;
  }
  return E;
}

// One camera sample: radiance (12 bands) seen along d from o, lamps visible directly.
export function cameraRadiance(sc, day, lumScale, o, d, r) {
  const acc = new Array(NB).fill(0);
  const h = intersect(sc, o, d);
  if (h.kind === 'lum') for (let b = 0; b < NB; b++) acc[b] += lumScale * sc.lums[h.lum].Le[b];
  tracePath(sc, day, lumScale, o, d, r, acc);
  return acc;
}

// Camera basis shared by the CPU preview and the GPU view (yaw 0 looks at the window, -z).
export function cameraRay(eye, yaw, pitch, fov, u, v, aspect) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f = [sy * cp, sp, -cy * cp], rt = [cy, 0, sy];
  const up = [rt[1] * f[2] - rt[2] * f[1], rt[2] * f[0] - rt[0] * f[2], rt[0] * f[1] - rt[1] * f[0]];
  const t = Math.tan(fov / 2), x = u * aspect * t, y = v * t;
  const d = [rt[0] * x + up[0] * y + f[0], rt[1] * x + up[1] * y + f[1], rt[2] * x + up[2] * y + f[2]];
  const l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l];
}

// XYZ (from band radiance) -> display sRGB bytes, same tone curve as the GPU display shader.
export function toDisplay(X, Y, Z, exposure) {
  const s = 683 * exposure; X *= s; Y *= s; Z *= s;
  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z, g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z, b = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
  const k = 1 / (1 + Math.max(Y, 1e-6));
  const enc = c => { c = Math.min(1, Math.max(0, c * k)); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)); };
  return [enc(r), enc(g), enc(b)];
}
