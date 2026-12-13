// Time integration of the light dose over an infusion, and the ICH Q1B comparison.
import { NB, lux, nearUV } from './spectra.js';
import { sunPosition, dayOfYear } from './sun.js';
import { daylightState } from './sky.js';

// ICH Q1B confirmatory exposure (option 1/2): not less than 1.2 million lux hours and
// not less than 200 watt hours per square metre of near-UV energy.
export const ICH = { luxh: 1.2e6, uvWh: 200 };

// Lamp dimming factor for a local clock hour: on between onH and offH, nightFrac otherwise.
export function lampFactor(hourLocal, onH, offH, nightFrac) {
  const h = ((hourLocal % 24) + 24) % 24;
  const on = onH <= offH ? (h >= onH && h < offH) : (h >= onH || h < offH);
  return on ? 1 : nightFrac;
}

// First-order photodegradation from one user-supplied reference point:
// fraction lost X at reference dose D gives k = -ln(1-X)/D, loss(dose) = 1 - exp(-k*dose).
export function firstOrderLoss(dose, refLossFrac, refDose) {
  if (!(refLossFrac > 0 && refLossFrac < 1 && refDose > 0)) return null;
  const k = -Math.log(1 - refLossFrac) / refDose;
  return 1 - Math.exp(-k * dose);
}

// Steps of a run in UTC milliseconds.
export function timeSteps(startMs, hours, stepMin = 15) {
  const n = Math.max(1, Math.round(hours * 60 / stepMin)), dt = hours / n, out = [];
  for (let i = 0; i < n; i++) out.push({ ms: startMs + (i + 0.5) * dt * 3600e3, dtH: dt });
  return out;
}

/**
 * Integrate the dose at the sensors.
 * est(day, lumScale, pos) -> E[12] (W/m^2 per band) is the tracer (GPU or CPU).
 * cfg: {lat, lon, tzH, wallAz, startMs, hours, aod, glassT, ground, curtainTau, onH, offH, nightFrac}
 * covers: {sensorKey: T[12]} container + cover transmission.
 */
export async function integrate(sc, cfg, covers, est, onProgress = () => {}) {
  const keys = Object.keys(sc.sensors);
  const steps = timeSteps(cfg.startMs, cfg.hours, cfg.stepMin || 15);
  const lampE = {}; for (const k of keys) lampE[k] = est(null, 1, sc.sensors[k].pos);
  const res = {}; for (const k of keys) res[k] = { series: [], outside: new Array(NB).fill(0), inside: new Array(NB).fill(0) };
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const sun = sunPosition(s.ms, cfg.lat, cfg.lon);
    const hourLocal = (new Date(s.ms).getUTCHours() + new Date(s.ms).getUTCMinutes() / 60 + cfg.tzH);
    const f = lampFactor(hourLocal, cfg.onH, cfg.offH, cfg.nightFrac);
    let day = null;
    if (sun.elevation > 0) day = daylightState({ sun, aod: cfg.aod, doy: dayOfYear(s.ms), wallAz: cfg.wallAz, glassT: cfg.glassT, ground: cfg.ground, curtainTau: cfg.curtainTau });
    for (const k of keys) {
      const Ed = day ? est(day, 0, sc.sensors[k].pos) : new Array(NB).fill(0);
      const E = Ed.map((v, b) => v + f * lampE[k][b]);
      const T = covers[k];
      const Ei = E.map((v, b) => v * T[b]);
      for (let b = 0; b < NB; b++) { res[k].outside[b] += E[b] * s.dtH; res[k].inside[b] += Ei[b] * s.dtH; }
      res[k].series.push({ ms: s.ms, lux: lux(Ei), uv: nearUV(Ei), luxDay: lux(Ed.map((v, b) => v * T[b])), sunEl: sun.elevation });
    }
    onProgress((i + 1) / steps.length);
    if (i % 4 === 3) await new Promise(r => setTimeout(r, 0));
  }
  for (const k of keys) {
    const r = res[k];
    r.luxh = lux(r.inside); r.uvWh = nearUV(r.inside);       // E*h -> lux*h, W*h/m^2
    r.luxhOut = lux(r.outside); r.uvWhOut = nearUV(r.outside);
    r.pctLux = 100 * r.luxh / ICH.luxh; r.pctUv = 100 * r.uvWh / ICH.uvWh;
    r.lampE = lampE[k];
  }
  return res;
}
