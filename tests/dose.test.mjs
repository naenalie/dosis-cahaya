import test from 'node:test';
import assert from 'node:assert/strict';
import { integrate, lampFactor, firstOrderLoss, timeSteps, ICH } from '../js/dose.js';
import { buildScene } from '../js/scene.js';
import { NB, lux, nearUV, VBAR } from '../js/spectra.js';
import { REFLECT } from '../js/materials.js';

test('lamp schedule, including a window that wraps past midnight', () => {
  assert.equal(lampFactor(12, 6, 22, 0.1), 1);
  assert.equal(lampFactor(23, 6, 22, 0.1), 0.1);
  assert.equal(lampFactor(2, 20, 4, 0), 1);
  assert.equal(lampFactor(12, 20, 4, 0), 0);
});

test('first-order kinetics passes through the reference point', () => {
  assert.ok(Math.abs(firstOrderLoss(5e5, 0.1, 5e5) - 0.1) < 1e-12);
  assert.ok(Math.abs(firstOrderLoss(1e6, 0.1, 5e5) - 0.19) < 1e-12);
  assert.equal(firstOrderLoss(1, 0, 1), null);
});

test('time steps cover the whole run', () => {
  const s = timeSteps(0, 24, 15); assert.equal(s.length, 96);
  assert.ok(Math.abs(s.reduce((a, b) => a + b.dtH, 0) - 24) < 1e-12);
});

test('integration of a constant field is exact, and lux/near-UV are computed per band', async () => {
  const sc = buildScene({});
  const E = new Array(NB).fill(0); E[2] = 0.5; E[9] = 1; // 0.5 W/m2 in 340-360 nm, 1 W/m2 in 520-560 nm
  const T = new Array(NB).fill(0.5);
  const est = (day, ls) => (day ? new Array(NB).fill(0) : E);
  const r = await integrate(sc, { lat: 0, lon: 0, tzH: 0, wallAz: 0, startMs: Date.UTC(2026, 0, 1), hours: 10, aod: 'bersih', glassT: T, ground: REFLECT.tanahLuar, curtainTau: 0, onH: 0, offH: 0, nightFrac: 1 }, { kantong: T, spuit: T }, est);
  const want = 683 * VBAR[9] * 0.5 * 10;
  assert.ok(Math.abs(r.kantong.luxh - want) < 1e-6 * want);
  assert.ok(Math.abs(r.kantong.uvWh - 0.25 * 10) < 1e-9);
  assert.ok(Math.abs(r.kantong.pctUv - 100 * 2.5 / ICH.uvWh) < 1e-9);
  assert.ok(Math.abs(lux(E) / (683 * VBAR[9]) - 1) < 1e-6 && nearUV(E) === 0.5);
});
