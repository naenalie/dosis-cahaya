import test from 'node:test';
import assert from 'node:assert/strict';
import { fluenceRate, intersect, sunVisible } from '../js/tracer-cpu.js';
import { furnaceScene, panelScene, rectSolidAngle } from '../js/validate.js';
import { buildScene } from '../js/scene.js';
import { NB } from '../js/spectra.js';
import { glassAngular, roomDir } from '../js/sky.js';

test('furnace: closed grey room gives 4*pi*Le/(1-rho)', () => {
  for (const rho of [0.3, 0.7]) {
    const f = furnaceScene(rho, 1);
    const E = fluenceRate(f.sc, null, 1, [1.1, 0.8, 4.2], 20000, 11);
    const err = Math.abs(E[6] / f.expected - 1);
    assert.ok(err < 0.01, `rho=${rho}: ${E[6]} vs ${f.expected}`);
  }
});

test('ceiling panel: E0 = Le * solid angle (Van Oosterom-Strackee)', () => {
  const p = panelScene(2);
  for (const pos of [[2, 1.0, 0.8], [0.6, 2.0, 1.3], [3.5, 0.3, 5.5]]) {
    const E = fluenceRate(p.sc, null, 1, pos, 20000, 5);
    const ex = p.expectedAt(pos);
    assert.ok(Math.abs(E[9] / ex - 1) < 0.01, `${pos}: ${E[9]} vs ${ex}`);
  }
});

test('solid angle formula: small square ~ A/d^2, hemisphere-sized plane ~ 2*pi', () => {
  const s = rectSolidAngle([0, 0, 0], [[-0.01, 0.01, 10], [0.01, 0.01, 10], [0.01, -0.01, 10], [-0.01, -0.01, 10]].map(([x, y, z]) => [x, z, y]));
  assert.ok(Math.abs(s / (4e-4 / 100) - 1) < 1e-3);
  const big = rectSolidAngle([0, 0, 0], [[-1e4, 1, -1e4], [1e4, 1, -1e4], [1e4, 1, 1e4], [-1e4, 1, 1e4]]);
  assert.ok(Math.abs(big / (2 * Math.PI) - 1) < 1e-3);
});

test('direct sun through the window: deterministic patch on the floor', () => {
  const sc = buildScene({ nLum: 0 }); sc.boxes = []; sc.cylinders = [];
  sc.test = { albedo: 0, albedoArr: new Array(NB).fill(0) };
  const sunDir = roomDir(270, 35, 270); // straight in, 35 deg up
  const day = { up: true, sunDir, dni: new Array(NB).fill(100), dhi: new Array(NB).fill(0), norm: 1, groundL: new Array(NB).fill(0), glassT: new Array(NB).fill(0.8), curtainTau: 0, curtainL: new Array(NB).fill(0) };
  // a point whose ray toward the sun exits through the middle of the window
  const w = sc.win, mid = [(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, 0];
  const p = [mid[0] - sunDir[0] * 1.0 / -sunDir[2], mid[1] - sunDir[1] * 1.0 / -sunDir[2], 1.0];
  assert.equal(sunVisible(sc, p, sunDir), true);
  const E = fluenceRate(sc, day, 0, p, 200, 1);
  const ex = 100 * 0.8 * glassAngular(-sunDir[2]);
  assert.ok(Math.abs(E[5] - ex) < 1e-9, `${E[5]} vs ${ex}`);
  const q = [w.x1 + 0.6, 1.0, 1.0]; // beside the window: in shadow
  assert.equal(sunVisible(sc, q, sunDir), false);
  assert.equal(fluenceRate(sc, day, 0, q, 200, 1)[5], 0);
});

test('ray hits: box faces, pole and window are found', () => {
  const sc = buildScene({});
  const h = intersect(sc, [2, 1.5, 3], [0, 0, -1]);
  assert.equal(h.kind, 'window'); assert.ok(Math.abs(h.t - 3) < 1e-9);
  const pole = sc.cylinders[0];
  const hp = intersect(sc, [2, 1.0, pole.z], [-1, 0, 0]);
  assert.ok(Math.abs(hp.t - (2 - pole.x - pole.r)) < 1e-9);
});
