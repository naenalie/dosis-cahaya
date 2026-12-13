// Reproduces every number and figure input in the README with the CPU reference tracer.
// node tools/case_study.mjs  -> docs/case_study.json
import { writeFileSync } from 'node:fs';
import { buildScene } from '../js/scene.js';
import { fluenceRate } from '../js/tracer-cpu.js';
import { integrate } from '../js/dose.js';
import { GLASS, CURTAIN, COVER, REFLECT } from '../js/materials.js';
import { furnaceScene, panelScene } from '../js/validate.js';
import { NB, CENTER, lux } from '../js/spectra.js';
import { sunPosition, dayOfYear } from '../js/sun.js';
import { daylightState } from '../js/sky.js';

const PATHS = +(process.env.PATHS || 3000);
const base = {
  lat: -6.20, lon: 106.82, tzH: 7, wallAz: 270, startMs: Date.UTC(2026, 11, 15, 1, 0), hours: 24,
  aod: 'bersih', glassT: GLASS.bening.T, ground: REFLECT.tanahLuar, curtainTau: 0, onH: 6, offH: 22, nightFrac: 0.1,
};
let seed = 1;
async function run(sceneP, cfgP = {}, covers = { kantong: COVER.bening.T, spuit: COVER.bening.T }) {
  const sc = buildScene(sceneP);
  const cfg = { ...base, ...cfgP };
  const est = (day, ls, pos) => fluenceRate(sc, day, ls, pos, PATHS, seed++);
  const r = await integrate(sc, cfg, covers, est);
  const pick = x => ({ luxh: x.luxh, uvWh: x.uvWh, pctLux: x.pctLux, pctUv: x.pctUv, luxhOut: x.luxhOut, uvWhOut: x.uvWhOut,
    series: x.series.map(p => ({ h: (p.ms - cfg.startMs) / 3600e3, lux: p.lux, uv: p.uv, sunEl: p.sunEl })) });
  return { kantong: pick(r.kantong), spuit: pick(r.spuit) };
}
const out = {};
const t0 = Date.now();
out.baseline = await run({ poleZ: 1.6 });
console.log('baseline', out.baseline.kantong.luxh.toFixed(0), out.baseline.kantong.uvWh.toFixed(2), out.baseline.spuit.luxh.toFixed(0), out.baseline.spuit.uvWh.toFixed(2));

out.distance = [];
for (const z of [1.0, 1.6, 2.2, 2.8, 3.4, 4.0, 4.6, 5.2]) {
  const r = await run({ poleZ: z }); out.distance.push({ z, bag: r.kantong.luxh, bagUv: r.kantong.uvWh, syr: r.spuit.luxh, syrUv: r.spuit.uvWh });
  console.log('dist', z, r.kantong.luxh.toFixed(0), r.kantong.uvWh.toFixed(2));
}
out.orientation = [];
for (const [name, az] of [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]]) {
  const r = await run({ poleZ: 1.6 }, { wallAz: az }); out.orientation.push({ name, az, luxh: r.kantong.luxh, uvWh: r.kantong.uvWh });
}
out.mitigation = [];
const mit = [
  ['Clear bag, open window', {}, COVER.bening.T],
  ['UV-blocking window film', { glassT: GLASS.uvcut.T }, COVER.bening.T],
  ['Thin curtain closed', { curtainTau: CURTAIN.tipis.tau }, COVER.bening.T],
  ['Amber overbag', {}, COVER.amber.T],
  ['Cloth wrap', {}, COVER.kain.T],
  ['Hazy sky (AOD 0.35)', { aod: 'berkabut' }, COVER.bening.T],
];
for (const [name, cfgP, T] of mit) {
  const r = await run({ poleZ: 1.6 }, cfgP, { kantong: T, spuit: T }); out.mitigation.push({ name, luxh: r.kantong.luxh, uvWh: r.kantong.uvWh });
}

// validation + convergence (RMS relative error over seeds)
const f = furnaceScene(0.5, 1), p = panelScene(1), pos = [2, 1.0, 0.8], ex = p.expectedAt(pos);
out.validation = {
  furnace: { expected: f.expected, got: fluenceRate(f.sc, null, 1, [2, 1.4, 3], 200000, 3)[6] },
  panel: { expected: ex, got: fluenceRate(p.sc, null, 1, pos, 200000, 3)[6] },
};
out.convergence = [];
for (const N of [64, 256, 1024, 4096, 16384]) {
  let s2 = 0, s2f = 0; const K = 24;
  for (let k = 0; k < K; k++) {
    s2 += (fluenceRate(p.sc, null, 1, pos, N, 1000 + k)[6] / ex - 1) ** 2;
    s2f += (fluenceRate(f.sc, null, 1, [2, 1.4, 3], N, 2000 + k)[6] / f.expected - 1) ** 2;
  }
  out.convergence.push({ N, panel: Math.sqrt(s2 / K), furnace: Math.sqrt(s2f / K) });
}
// spectrum at the bag at 15:30 local, with and without the room
const sc = buildScene({ poleZ: 1.6 }); const ms = Date.UTC(2026, 11, 15, 8, 30);
const day = daylightState({ sun: sunPosition(ms, base.lat, base.lon), aod: 'bersih', doy: dayOfYear(ms), wallAz: 270, glassT: GLASS.bening.T, ground: REFLECT.tanahLuar, curtainTau: 0 });
const Ed = fluenceRate(sc, day, 0, sc.sensors.kantong.pos, 20000, 9), El = fluenceRate(sc, null, 1, sc.sensors.kantong.pos, 20000, 9);
out.spectrum = { center: CENTER, day: Ed, lamps: El, luxDay: lux(Ed), luxLamps: lux(El) };
// CPU speed
let t = Date.now(); fluenceRate(sc, day, 1, sc.sensors.kantong.pos, 20000, 4); out.cpuPathsPerSec = 20000 / ((Date.now() - t) / 1000);
out.paths = PATHS; out.seconds = (Date.now() - t0) / 1000;
writeFileSync(new URL('../docs/case_study.json', import.meta.url), JSON.stringify(out));
console.log(JSON.stringify({ validation: out.validation, convergence: out.convergence, mitigation: out.mitigation, orientation: out.orientation, cpu: out.cpuPathsPerSec, s: out.seconds }, null, 1));
