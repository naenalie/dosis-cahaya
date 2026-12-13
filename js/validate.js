// Validation scenes with closed-form answers, used by the tests and shown in the README.
import { NB } from './spectra.js';
import { buildScene } from './scene.js';

// Closed grey room, every surface albedo rho and self-emitting Le, no window, no lamps.
// Scalar irradiance anywhere inside: E0 = 4*pi*Le/(1-rho).
export function furnaceScene(rho = 0.5, Le = 1) {
  const sc = buildScene({ nLum: 0 });
  sc.boxes = []; sc.cylinders = []; sc.lums = [];
  sc.win = { x0: 0, x1: 0, y0: 0, y1: 0 };
  sc.test = { wallEmit: Le, albedo: rho, albedoArr: new Array(NB).fill(rho), blackWindow: true };
  sc.maxDepth = 200;
  return { sc, expected: 4 * Math.PI * Le / (1 - rho) };
}

// Solid angle of an axis-aligned rectangle seen from p (Van Oosterom & Strackee, two triangles).
export function rectSolidAngle(p, corners) {
  const tri = (a, b, c) => {
    const A = a.map((v, i) => v - p[i]), B = b.map((v, i) => v - p[i]), C = c.map((v, i) => v - p[i]);
    const la = Math.hypot(...A), lb = Math.hypot(...B), lc = Math.hypot(...C);
    const det = A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0]);
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const den = la * lb * lc + dot(A, B) * lc + dot(A, C) * lb + dot(B, C) * la;
    return Math.abs(2 * Math.atan2(det, den));
  };
  const [a, b, c, d] = corners;
  return tri(a, b, c) + tri(a, c, d);
}

// Black room, one ceiling panel of constant radiance Le: E0 = Le * solid angle.
export function panelScene(Le = 1) {
  const sc = buildScene({ nLum: 1 });
  sc.boxes = []; sc.cylinders = [];
  sc.lums[0].Le = new Array(NB).fill(Le);
  sc.test = { albedo: 0, albedoArr: new Array(NB).fill(0), blackWindow: true };
  const L = sc.lums[0];
  const corners = [[L.x0, L.y, L.z0], [L.x1, L.y, L.z0], [L.x1, L.y, L.z1], [L.x0, L.y, L.z1]];
  return { sc, expectedAt: p => Le * rectSolidAngle(p, corners) };
}
