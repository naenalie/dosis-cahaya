// Offline CPU render of the ward for the README (visible light and near-UV views).
// node tools/render.mjs [spp] -> docs/render_visible.ppm, docs/render_uv.ppm
import { writeFileSync } from 'node:fs';
import { buildScene } from '../js/scene.js';
import { cameraRadiance, cameraRay, toDisplay, mulberry32, fluenceRate } from '../js/tracer-cpu.js';
import { sunPosition, dayOfYear } from '../js/sun.js';
import { daylightState } from '../js/sky.js';
import { GLASS, REFLECT } from '../js/materials.js';
import { CMF, NB, lux, nearUV } from '../js/spectra.js';

const SPP = +(process.argv[2] || 24), W = 480, H = 300;
const sc = buildScene({ poleZ: 1.6 });
const ms = Date.UTC(2026, 11, 15, 8, 0); // 15:00 WIB
const day = daylightState({ sun: sunPosition(ms, -6.2, 106.82), aod: 'bersih', doy: dayOfYear(ms), wallAz: 270, glassT: GLASS.bening.T, ground: REFLECT.tanahLuar, curtainTau: 0 });
const eye = [sc.W - 1.35, 1.62, sc.D - 0.12], yaw = -0.30, pitch = -0.14, fov = 0.75 * 1.0;
const E = fluenceRate(sc, day, 1, sc.sensors.kantong.pos, 4000, 3);
const exposure = 2.2 / lux(E), uvMax = nearUV(E) / (4 * Math.PI) * 3;
const r = mulberry32(42), vis = new Uint8Array(W * H * 3), uv = new Uint8Array(W * H * 3);
const ramp = t => { const a = [0.06, 0.07, 0.16], b = [0.47, 0.20, 0.62], c = [0.98, 0.80, 0.25];
  const m = t < 0.5 ? a.map((v, i) => v + (b[i] - v) * t * 2) : b.map((v, i) => v + (c[i] - v) * (t * 2 - 1));
  return m.map(c => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))); };
const marks = [sc.sensors.kantong.pos, sc.sensors.spuit.pos];
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  let X = 0, Y = 0, Z = 0, U = 0;
  for (let s = 0; s < SPP; s++) {
    const u = ((i + r()) / W) * 2 - 1, v = 1 - ((j + r()) / H) * 2;
    const d = cameraRay(eye, yaw, pitch, fov, u, v, W / H);
    const L = cameraRadiance(sc, day, 1, eye, d, r);
    for (let b = 0; b < NB; b++) { X += L[b] * CMF.x[b]; Y += L[b] * CMF.y[b]; Z += L[b] * CMF.z[b]; }
    U += L[1] + L[2] + L[3] + L[4];
  }
  const k = (j * W + i) * 3;
  let c = toDisplay(X / SPP, Y / SPP, Z / SPP, exposure), cu = ramp(Math.min(1, Math.sqrt(U / SPP / uvMax)));
  const d = cameraRay(eye, yaw, pitch, fov, ((i + 0.5) / W) * 2 - 1, 1 - ((j + 0.5) / H) * 2, W / H);
  marks.forEach((m, mi) => { const oc = eye.map((e, a) => e - m[a]); const b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2], cc = oc[0] ** 2 + oc[1] ** 2 + oc[2] ** 2 - 0.0036, h = b * b - cc;
    if (h > 0 && -b - Math.sqrt(h) > 0) { const col = Math.sqrt(h) / 0.06 < 0.45 ? [26, 26, 26] : (mi === 0 ? [33, 178, 217] : [245, 115, 26]); c = col; cu = col; } });
  vis.set(c, k); uv.set(cu, k);
}
const ppm = buf => Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), Buffer.from(buf)]);
writeFileSync(new URL('../docs/render_visible.ppm', import.meta.url), ppm(vis));
writeFileSync(new URL('../docs/render_uv.ppm', import.meta.url), ppm(uv));
console.log('done', SPP, 'spp');
