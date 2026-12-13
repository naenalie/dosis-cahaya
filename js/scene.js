// Parametric hospital-ward scene shared by the CPU reference tracer and the GPU tracer.
// Room space: x across the room, y up, z away from the window wall (window at z = 0).
import { NB, LUMINAIRES } from './spectra.js';
import { REFLECT } from './materials.js';

export const DEFAULTS = {
  W: 4.0, H: 2.8, D: 6.0,
  winW: 2.0, winH: 1.5, winSill: 0.85, winCx: 2.0,
  poleZ: 1.6,                     // distance of the IV pole from the window wall (m)
  nLum: 3, lumFlux: 3000, lumType: 'LED-B3',
};

export function buildScene(p0 = {}) {
  const p = { ...DEFAULTS, ...p0 };
  const R = REFLECT;
  const poleZ = Math.min(Math.max(p.poleZ, 0.9), p.D - 0.8);
  const bedZ = poleZ + 0.75;
  const tableZ = poleZ - 0.52;
  const boxes = [
    { name: 'ranjang', min: [0.05, 0.0, bedZ - 0.48], max: [2.05, 0.58, bedZ + 0.48], R: R.seprai },
    { name: 'pasien', min: [0.35, 0.58, bedZ - 0.30], max: [1.90, 0.80, bedZ + 0.30], R: R.seprai },
    { name: 'bantal', min: [0.08, 0.58, bedZ - 0.30], max: [0.40, 0.72, bedZ + 0.30], R: R.seprai },
    { name: 'meja', min: [0.10, 0.0, tableZ - 0.22], max: [0.56, 0.75, tableZ + 0.22], R: R.kayu },
    { name: 'pompa', min: [0.16, 0.75, tableZ - 0.12], max: [0.46, 0.90, tableZ + 0.12], R: R.plastikAbu },
    { name: 'lemari', min: [p.W - 0.55, 0.0, p.D - 1.6], max: [p.W - 0.02, 1.9, p.D - 0.6], R: R.kayu },
  ];
  const cylinders = [
    { name: 'tiang', x: 0.40, z: poleZ, r: 0.016, y0: 0.0, y1: 1.95, R: R.logam },
  ];
  const lums = [];
  const spd = LUMINAIRES[p.lumType].wPerLm;
  for (let i = 0; i < p.nLum; i++) {
    const cz = p.D * (i + 0.5) / p.nLum, cx = p.W / 2, s = 0.3;
    const area = 0.36;
    lums.push({ x0: cx - s, x1: cx + s, z0: cz - s, z1: cz + s, y: p.H, area,
      Le: spd.map(w => p.lumFlux * w / (Math.PI * area)) });
  }
  const win = { x0: p.winCx - p.winW / 2, x1: p.winCx + p.winW / 2, y0: p.winSill, y1: Math.min(p.H - 0.05, p.winSill + p.winH) };
  const sensors = {
    kantong: { label: 'Kantong infus di tiang', pos: [0.40 + 0.06, 1.72, poleZ] },
    spuit: { label: 'Spuit di syringe pump', pos: [0.31, 0.93, tableZ] },
  };
  return {
    params: p, W: p.W, H: p.H, D: p.D, win,
    wallR: R.catPutih, ceilR: R.catPutih, floorR: R.lantaiVinil, lumR: R.lampu, ground: R.tanahLuar,
    boxes, cylinders, lums, sensors,
    test: null,          // validation scenes set this (see validate.js)
  };
}

export function bandsOK(a) { return Array.isArray(a) && a.length === NB; }
