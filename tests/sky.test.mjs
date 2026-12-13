import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { skyBands, cieClear, cieNorm, glassAngular, roomDir, daylightState, outsideRadiance } from '../js/sky.js';
import { distanceFactor } from '../js/sun.js';
import { NB } from '../js/spectra.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/spctrl2.json', import.meta.url)));

test('1-degree SPCTRL2 table reproduces pvlib at off-grid zenith angles', () => {
  for (const c of fx) {
    const { dni, dhi } = skyBands(c.zen, c.atm, 1);
    const f = distanceFactor(1);
    for (let b = 1; b < NB; b++) {
      const e1 = Math.abs(dni[b] / f - c.dni[b]) / Math.max(c.dni[b], 0.05);
      const e2 = Math.abs(dhi[b] / f - c.dhi[b]) / Math.max(c.dhi[b], 0.05);
      assert.ok(e1 < 0.02 && e2 < 0.02, `${c.atm} z=${c.zen} band ${b}: ${e1} ${e2}`);
    }
  }
});

test('CIE clear-sky radiance integrates to the diffuse horizontal irradiance', () => {
  const sun = roomDir(200, 50, 270);
  const norm = cieNorm(sun);
  // independent integration on a finer, differently-centred grid
  let s = 0; const nT = 180, nP = 360;
  for (let i = 0; i < nT; i++) { const th = (i + 0.5) / nT * Math.PI / 2, c = Math.cos(th), st = Math.sin(th);
    for (let j = 0; j < nP; j++) { const ph = (j + 0.25) / nP * 2 * Math.PI; const d = [st * Math.cos(ph), c, st * Math.sin(ph)];
      s += cieClear(c, d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2]) / norm * c * st; } }
  s *= (Math.PI / 2 / nT) * (2 * Math.PI / nP);
  assert.ok(Math.abs(s - 1) < 0.01, `hemispheric integral ${s}`);
});

test('glass angular factor: 1 at normal incidence, decreasing, ~0 at grazing', () => {
  assert.ok(Math.abs(glassAngular(1) - 1) < 1e-12);
  let prev = 1; for (let a = 5; a <= 89; a += 5) { const g = glassAngular(Math.cos(a * Math.PI / 180)); assert.ok(g <= prev + 1e-12); prev = g; }
  assert.ok(glassAngular(Math.cos(89.9 * Math.PI / 180)) < 0.02);
  assert.ok(Math.abs(glassAngular(Math.cos(60 * Math.PI / 180)) - 0.9) < 0.05);
});

test('room direction convention: sun in front of a west window points out through z = 0', () => {
  const d = roomDir(270, 0, 270); assert.ok(Math.abs(d[2] + 1) < 1e-12);
  const n = roomDir(0, 0, 270); assert.ok(Math.abs(n[0] - 1) < 1e-12); // looking out of a west window, north is on the right (+x)
  const day = daylightState({ sun: { elevation: 30, azimuth: 250 }, aod: 'bersih', doy: 80, wallAz: 270, glassT: new Array(NB).fill(1), ground: new Array(NB).fill(0.2), curtainTau: 0 });
  const out = new Array(NB); outsideRadiance(day, [0, -0.5, -0.866], out);
  assert.ok(Math.abs(out[8] - day.groundL[8]) < 1e-12);
});
