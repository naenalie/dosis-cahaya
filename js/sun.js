// Sun position after the NOAA Solar Calculator (Meeus, "Astronomical Algorithms").
// Input: UTC time in ms, latitude/longitude in degrees (east positive).
// Output: elevation (with a simple refraction correction) and azimuth (deg, from north, clockwise).
const RAD = Math.PI / 180;

export function julianDay(ms) { return ms / 86400000 + 2440587.5; }

export function sunPosition(ms, lat, lon) {
  const jd = julianDay(ms);
  const T = (jd - 2451545.0) / 36525;
  const L0 = ((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360 + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T))
    + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T)
    + Math.sin(3 * M * RAD) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD;
  const y = Math.tan(eps * RAD / 2) ** 2;
  const eqTime = 4 / RAD * (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD)); // minutes
  const d = new Date(ms);
  const utcMin = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 + d.getUTCMilliseconds() / 60000;
  let tst = (utcMin + eqTime + 4 * lon) % 1440; if (tst < 0) tst += 1440;
  let ha = tst / 4 - 180;                       // hour angle, deg
  const cosZ = Math.sin(lat * RAD) * Math.sin(decl * RAD) + Math.cos(lat * RAD) * Math.cos(decl * RAD) * Math.cos(ha * RAD);
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZ))) / RAD;
  const elevGeo = 90 - zen;
  // azimuth (from north, clockwise)
  const az0 = Math.atan2(Math.sin(ha * RAD), Math.cos(ha * RAD) * Math.sin(lat * RAD) - Math.tan(decl * RAD) * Math.cos(lat * RAD)) / RAD;
  const azimuth = (az0 + 180 + 360) % 360;
  return { elevation: elevGeo + refraction(elevGeo), elevationGeometric: elevGeo, azimuth, declination: decl, eqTime };
}

// NOAA's atmospheric refraction approximation (degrees).
export function refraction(h) {
  if (h > 85) return 0;
  const t = Math.tan(h * RAD);
  let r;
  if (h > 5) r = 58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5;
  else if (h > -0.575) r = 1735 + h * (-518.2 + h * (103.4 + h * (-12.79 + h * 0.711)));
  else r = -20.772 / t;
  return r / 3600;
}

// Earth-Sun distance factor (Spencer 1971), (r0/r)^2
export function distanceFactor(dayOfYear) {
  const B = 2 * Math.PI * (dayOfYear - 1) / 365;
  return 1.00011 + 0.034221 * Math.cos(B) + 0.00128 * Math.sin(B) + 0.000719 * Math.cos(2 * B) + 0.000077 * Math.sin(2 * B);
}

export function dayOfYear(ms) {
  const d = new Date(ms); const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((ms - start) / 86400000) + 1;
}
