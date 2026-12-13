// Clear-sky daylight: SPCTRL2 band spectra (pre-tabulated) + CIE standard clear sky
// (ISO 15469 / CIE S 011, type 12) for the angular radiance distribution.
import { DATA } from './spectra-data.js';
import { NB } from './spectra.js';
import { distanceFactor } from './sun.js';

const RAD = Math.PI / 180;

// Attenuation is exponential in air mass, so interpolate the table in log space.
const lerpLog = (a, b, t) => (a > 0 && b > 0 ? Math.exp(Math.log(a) * (1 - t) + Math.log(b) * t) : a * (1 - t) + b * t);

// Band DNI and DHI (W/m^2 per band) for a sun at apparent zenith zenDeg.
export function skyBands(zenDeg, aod = 'bersih', doy = 80) {
  const lut = DATA.sky[aod];
  const dni = new Array(NB).fill(0), dhi = new Array(NB).fill(0);
  if (!(zenDeg < 89)) return { dni, dhi };
  const i = Math.floor(zenDeg), t = zenDeg - i, f = distanceFactor(doy);
  for (let b = 0; b < NB; b++) {
    dni[b] = f * lerpLog(lut.dni[i][b], lut.dni[i + 1][b], t);
    dhi[b] = f * lerpLog(lut.dhi[i][b], lut.dhi[i + 1][b], t);
  }
  return { dni, dhi };
}

// CIE clear sky (type 12): a=-1, b=-0.32, c=10, d=-3, e=0.45. Unnormalised relative radiance.
export function cieClear(dirY, cosGamma) {
  const cz = Math.max(dirY, 0.01);
  const g = Math.acos(Math.min(1, Math.max(-1, cosGamma)));
  const phi = 1 - Math.exp(-0.32 / cz);
  const f = 1 + 10 * (Math.exp(-3 * g) - Math.exp(-3 * Math.PI / 2)) + 0.45 * cosGamma * cosGamma;
  return phi * f;
}

// Normalisation so that integral over the upper hemisphere of L*cos(theta) equals DHI.
export function cieNorm(sunDir) {
  const nT = 48, nP = 96; let s = 0;
  for (let i = 0; i < nT; i++) {
    const th = (i + 0.5) / nT * Math.PI / 2, ct = Math.cos(th), st = Math.sin(th);
    for (let j = 0; j < nP; j++) {
      const ph = (j + 0.5) / nP * 2 * Math.PI;
      const d = [st * Math.cos(ph), ct, st * Math.sin(ph)];
      const cg = d[0] * sunDir[0] + d[1] * sunDir[1] + d[2] * sunDir[2];
      s += cieClear(ct, cg) * ct * st;
    }
  }
  return s * (Math.PI / 2 / nT) * (2 * Math.PI / nP);
}

// Fresnel transmission of a two-surface glass pane relative to normal incidence.
export function glassAngular(cosI) {
  const n = 1.52, c = Math.min(1, Math.max(1e-4, cosI));
  const s = Math.sqrt(Math.max(0, 1 - c * c)) / n, ct = Math.sqrt(1 - s * s);
  const rs = ((c - n * ct) / (c + n * ct)) ** 2, rp = ((ct - n * c) / (ct + n * c)) ** 2;
  const R = 0.5 * (rs + rp), R0 = ((n - 1) / (n + 1)) ** 2;
  return ((1 - R) / (1 - R0)) ** 2;
}

// Room-space unit vector for a world direction (azimuth from north, elevation), when the
// window wall's outward normal (room -z) faces azimuth wallAz.
export function roomDir(azDeg, elDeg, wallAz) {
  const a = (azDeg - wallAz) * RAD, e = elDeg * RAD;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

// Everything the tracers need about the outside at one instant.
export function daylightState({ sun, aod, doy, wallAz, glassT, ground, curtainTau }) {
  const zen = 90 - sun.elevation;
  const { dni, dhi } = skyBands(zen, aod, doy);
  const up = sun.elevation > 0;
  const sunDir = roomDir(sun.azimuth, Math.max(sun.elevation, 0), wallAz);
  const norm = up ? cieNorm(sunDir) : 1;
  const cosZ = Math.max(0, Math.sin(sun.elevation * RAD));
  const groundL = dni.map((v, b) => ground[b] * (v * cosZ + dhi[b]) / Math.PI);
  const st = { up, sunDir, dni, dhi, norm, groundL, glassT, curtainTau, curtainL: new Array(NB).fill(0) };
  if (curtainTau > 0 && up) {
    // Irradiance transmitted through the glass onto the inner window plane, then diffused.
    const Ew = windowIrradiance(st);
    st.curtainL = Ew.map(e => curtainTau * e / Math.PI);
  }
  return st;
}

// Radiance of the outside seen through the window along room direction d (d.z < 0), before glass.
export function outsideRadiance(st, d, out) {
  if (!st.up) { out.fill(0); return out; }
  if (d[1] > 0) {
    const cg = d[0] * st.sunDir[0] + d[1] * st.sunDir[1] + d[2] * st.sunDir[2];
    const f = cieClear(d[1], cg) / st.norm;
    for (let b = 0; b < NB; b++) out[b] = st.dhi[b] * f;
  } else for (let b = 0; b < NB; b++) out[b] = st.groundL[b];
  return out;
}

// Irradiance on the inner side of the window plane (normal +z into the room), after the glass.
export function windowIrradiance(st) {
  const E = new Array(NB).fill(0), L = new Array(NB);
  const nT = 32, nP = 64;
  for (let i = 0; i < nT; i++) {
    const th = (i + 0.5) / nT * Math.PI / 2, c = Math.cos(th), s = Math.sin(th);
    for (let j = 0; j < nP; j++) {
      const ph = (j + 0.5) / nP * 2 * Math.PI;
      const d = [s * Math.cos(ph), s * Math.sin(ph), -c];  // looking out through the window
      outsideRadiance(st, d, L);
      const w = c * s * (Math.PI / 2 / nT) * (2 * Math.PI / nP) * glassAngular(c);
      for (let b = 0; b < NB; b++) E[b] += L[b] * st.glassT[b] * w;
    }
  }
  const cs = -st.sunDir[2];
  if (st.up && cs > 0) for (let b = 0; b < NB; b++) E[b] += st.dni[b] * cs * st.glassT[b] * glassAngular(cs);
  return E;
}
