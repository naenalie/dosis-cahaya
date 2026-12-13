// Spectral bands and the per-band helpers shared by the CPU and GPU tracers.
import { DATA } from './spectra-data.js';

export const EDGES = DATA.edges;
export const NB = EDGES.length - 1;                     // 12 bands
export const WIDTH = EDGES.slice(1).map((b, i) => b - EDGES[i]);
export const CENTER = EDGES.slice(1).map((b, i) => (b + EDGES[i]) / 2);
export const UV_BANDS = [1, 2, 3, 4];                   // 320-400 nm, ICH Q1B "near UV"
export const VBAR = DATA.vbar;
export const CMF = { x: DATA.xbar, y: DATA.ybar, z: DATA.zbar };
export const LUMINAIRES = DATA.luminaires;
export const KM = 683;                                   // lm/W

export const zeros = () => new Array(NB).fill(0);

// Illuminance (lux) from band-integrated irradiance (W/m^2 per band).
export function lux(E) { let s = 0; for (let b = 0; b < NB; b++) s += E[b] * VBAR[b]; return KM * s; }
// Near-UV irradiance 320-400 nm (W/m^2).
export function nearUV(E) { let s = 0; for (const b of UV_BANDS) s += E[b]; return s; }

// Evaluate a "typical curve" given at band centres or as {nm: value} pairs, linearly interpolated.
export function curve(points) {
  const xs = Object.keys(points).map(Number).sort((a, b) => a - b);
  return CENTER.map(c => {
    if (c <= xs[0]) return points[xs[0]];
    if (c >= xs[xs.length - 1]) return points[xs[xs.length - 1]];
    let i = 0; while (xs[i + 1] < c) i++;
    const t = (c - xs[i]) / (xs[i + 1] - xs[i]);
    return points[xs[i]] * (1 - t) + points[xs[i + 1]] * t;
  });
}
