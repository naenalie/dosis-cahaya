import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sunPosition } from '../js/sun.js';

const cases = JSON.parse(readFileSync(new URL('./fixtures/sun_spa.json', import.meta.url)));

// Refraction models differ only below ~1 degree, where the sun adds nothing indoors.
test('sun position matches NREL SPA (pvlib) on 400 random cases', () => {
  let maxEl = 0, maxAz = 0;
  for (const c of cases) {
    const s = sunPosition(c.ms, c.lat, c.lon);
    maxEl = Math.max(maxEl, Math.abs(s.elevationGeometric - c.elevGeo));
    if (c.elevGeo > 1) maxEl = Math.max(maxEl, Math.abs(s.elevation - c.elev));
    if (c.elevGeo < 89) { let d = Math.abs(s.azimuth - c.az) % 360; if (d > 180) d = 360 - d; maxAz = Math.max(maxAz, d * Math.cos(c.elevGeo * Math.PI / 180)); }
  }
  assert.ok(maxEl < 0.05, `elevation error ${maxEl}`);
  assert.ok(maxAz < 0.05, `azimuth error ${maxAz}`);
});
