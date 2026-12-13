import { buildScene } from './scene.js';
import { GLTracer } from './tracer-gl.js';
import { fluenceRate } from './tracer-cpu.js';
import { integrate, ICH, firstOrderLoss, lampFactor } from './dose.js';
import { sunPosition, dayOfYear } from './sun.js';
import { daylightState } from './sky.js';
import { GLASS, CURTAIN, COVER, REFLECT } from './materials.js';
import { LUMINAIRES, NB, lux, nearUV } from './spectra.js';
import { lineChart } from './chart.js';
import { furnaceScene, panelScene } from './validate.js';

const $ = id => document.getElementById(id);
const KOTA = [
  ['Jakarta', -6.20, 106.82, 7], ['Surabaya', -7.25, 112.75, 7], ['Medan', 3.59, 98.67, 7], ['Bandung', -6.91, 107.61, 7],
  ['Makassar', -5.15, 119.43, 8], ['Denpasar', -8.65, 115.22, 8], ['Jayapura', -2.53, 140.72, 9], ['Lainnya (isi sendiri)', null, null, null],
];
const ARAH = [['Utara', 0], ['Timur laut', 45], ['Timur', 90], ['Tenggara', 135], ['Selatan', 180], ['Barat daya', 225], ['Barat', 270], ['Barat laut', 315]];
const opt = (sel, list) => { sel.innerHTML = list.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); };

opt($('kota'), KOTA.map((k, i) => [i, k[0]]));
opt($('arah'), ARAH.map(([t, a]) => [a, `${t} (${a}°)`]));
opt($('kaca'), Object.entries(GLASS).map(([k, v]) => [k, v.label]));
opt($('gorden'), Object.entries(CURTAIN).map(([k, v]) => [k, v.label]));
opt($('lumType'), Object.entries(LUMINAIRES).map(([k, v]) => [k, v.label]));
opt($('covBag'), Object.entries(COVER).map(([k, v]) => [k, v.label]));
opt($('covSyr'), Object.entries(COVER).map(([k, v]) => [k, v.label]));

// defaults: the README case study
const set = (id, v) => { $(id).value = v; };
set('kota', 0); set('lat', -6.20); set('lon', 106.82); set('tz', 7);
set('tgl', '2026-12-15'); set('jam', '08:00'); set('lama', 24);
set('arah', 270); set('aod', 'bersih'); set('kaca', 'bening'); set('gorden', 'terbuka'); set('jarak', 1.6);
set('nLum', 3); set('flux', 3000); set('lumType', 'LED-B3'); set('onH', 6); set('offH', 22); set('night', 10);
set('covBag', 'bening'); set('covSyr', 'bening');

$('kota').addEventListener('change', () => { const k = KOTA[+$('kota').value]; if (k[1] != null) { set('lat', k[1]); set('lon', k[2]); set('tz', k[3]); } refreshView(); });

function readCfg() {
  const v = id => $(id).value, n = id => parseFloat($(id).value);
  const [Y, M, D] = v('tgl').split('-').map(Number), [hh, mm] = v('jam').split(':').map(Number);
  const tzH = n('tz');
  return {
    scene: { poleZ: n('jarak'), nLum: Math.round(n('nLum')), lumFlux: n('flux'), lumType: v('lumType') },
    lat: n('lat'), lon: n('lon'), tzH, wallAz: n('arah'),
    startMs: Date.UTC(Y, M - 1, D, hh, mm) - tzH * 3600e3, hours: Math.max(1, n('lama')),
    aod: v('aod'), glassT: GLASS[v('kaca')].T, ground: REFLECT.tanahLuar, curtainTau: CURTAIN[v('gorden')].tau,
    onH: n('onH'), offH: n('offH'), nightFrac: n('night') / 100,
    covers: { kantong: COVER[v('covBag')].T, spuit: COVER[v('covSyr')].T },
    kin: { loss: n('kLoss') / 100, dose: n('kDose'), basis: v('kBasis') },
    quality: +v('mutu'),
  };
}

// --- tracer ---
const cv = $('cv');
let gt = null;
try { gt = new GLTracer(cv); }
catch (e) { $('glMsg').hidden = false; $('glMsg').textContent = 'WebGL2 dengan tekstur float tidak tersedia di perangkat ini (' + e.message + '). Perhitungan dosis memakai CPU dan lebih lambat. Gambar di atas sudah dihitung sebelumnya untuk contoh bawaan (15 Desember pukul 15:00) dan tidak ikut berubah.'; useStill(); }

// Without a usable GPU, show the offline CPU renders of the default case instead of an empty canvas.
function useStill() {
  cv.hidden = true; $('still').hidden = false;
  document.querySelector('.timebar').hidden = true; $('spp').textContent = '160 sampel/piksel, CPU';
}

// The GPU result is only used after it reproduces known answers on this very device.
let selfCheck = null;
function gpuSelfCheck() {
  const lines = []; let ok = true;
  const f = furnaceScene(0.5, 1); gt.setScene(f.sc); gt.setLight(null, 0);
  const ef = gt.fluence([2, 1.4, 3], 2)[6] / f.expected - 1; ok = ok && Math.abs(ef) < 0.03;
  lines.push(`Ruang tertutup: galat ${(100 * ef).toFixed(2)} %`);
  const p = panelScene(1); gt.setScene(p.sc); gt.setLight(null, 1);
  const pos = [2, 1.0, 0.8], ep = gt.fluence(pos, 2)[6] / p.expectedAt(pos) - 1; ok = ok && Math.abs(ep) < 0.03;
  lines.push(`Panel lampu: galat ${(100 * ep).toFixed(2)} %`);
  const c = readCfg(), s2 = buildScene(c.scene), ms = c.startMs + 6.5 * 3600e3, sun = sunPosition(ms, c.lat, c.lon);
  const day = daylightState({ sun, aod: c.aod, doy: dayOfYear(ms), wallAz: c.wallAz, glassT: c.glassT, ground: c.ground, curtainTau: 0 });
  gt.setScene(s2); gt.setLight(day, 1);
  const Eg = gt.fluence(s2.sensors.kantong.pos, 2), Ec = fluenceRate(s2, day, 1, s2.sensors.kantong.pos, 4000, 77);
  const el = lux(Eg) / lux(Ec) - 1, eu = nearUV(Eg) / nearUV(Ec) - 1; ok = ok && Math.abs(el) < 0.06 && Math.abs(eu) < 0.06;
  lines.push(`Ruang rawat siang, GPU dibanding CPU: cahaya tampak ${(100 * el).toFixed(2)} %, UV ${(100 * eu).toFixed(2)} %`);
  return { ok, lines };
}
if (gt) {
  try { selfCheck = gpuSelfCheck(); } catch (e) { selfCheck = { ok: false, lines: ['Galat: ' + e.message] }; }
  if (!selfCheck.ok) {
    gt = null; $('glMsg').hidden = false;
    $('glMsg').textContent = 'GPU perangkat ini tidak lolos uji mandiri (' + selfCheck.lines.join('; ') + '). Perhitungan memakai CPU. Gambar di atas sudah dihitung sebelumnya untuk contoh bawaan.';
    useStill();
  }
}
window.__selfCheck = selfCheck;

let sc = null, cfg = null, view = 0, busy = false, exposure = 1 / 300, uvMax = 0.05;
let yaw = -0.30, pitch = -0.14;
const eyeOf = s => [s.W - 1.35, 1.62, s.D - 0.12];

function viewMs() { return cfg.startMs + (+$('tView').value) * 15 * 60e3; }
function dayAt(ms) {
  const sun = sunPosition(ms, cfg.lat, cfg.lon);
  return sun.elevation > 0 ? daylightState({ sun, aod: cfg.aod, doy: dayOfYear(ms), wallAz: cfg.wallAz, glassT: cfg.glassT, ground: cfg.ground, curtainTau: cfg.curtainTau }) : null;
}
function lampAt(ms) { const d = new Date(ms + cfg.tzH * 3600e3); return lampFactor(d.getUTCHours() + d.getUTCMinutes() / 60, cfg.onH, cfg.offH, cfg.nightFrac); }
const fmtTime = ms => { const d = new Date(ms + cfg.tzH * 3600e3); return d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][d.getUTCMonth()] + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };

function refreshView() {
  cfg = readCfg();
  $('jarakOut').textContent = cfg.scene.poleZ.toFixed(1) + ' m';
  $('tView').max = Math.round(cfg.hours * 4);
  const ms = viewMs(); $('tViewOut').textContent = fmtTime(ms);
  sc = buildScene(cfg.scene);
  if (!gt) return;
  gt.setScene(sc); const day = dayAt(ms); gt.setLight(day, lampAt(ms));
  const E = gt.fluence(sc.sensors.kantong.pos, 1);
  const lx = Math.max(20, lux(E)); exposure = 2.2 / lx; uvMax = Math.max(1e-4, nearUV(E) / (4 * Math.PI) * 3);
  gt.setCamera(eyeOf(sc), yaw, pitch);
}

function frame() {
  if (gt && sc && !busy && gt.accN < 1024) {
    gt.renderView(1);
    gt.display({ exposure, view, uvMax, marks: [sc.sensors.kantong.pos, sc.sensors.spuit.pos] });
    $('spp').textContent = gt.accN + ' sampel/piksel';
  }
  requestAnimationFrame(frame);
}

for (const b of document.querySelectorAll('.seg')) b.addEventListener('click', () => {
  view = +b.dataset.view; document.querySelectorAll('.seg').forEach(x => x.classList.toggle('on', x === b));
  if (gt) gt.display({ exposure, view, uvMax, marks: [sc.sensors.kantong.pos, sc.sensors.spuit.pos] });
  else $('still').src = view ? 'docs/render_uv.png' : 'docs/render_visible.png';
});
$('form').addEventListener('input', e => { if (e.target.closest('fieldset') && !['kLoss', 'kDose', 'kBasis', 'covBag', 'covSyr'].includes(e.target.id)) refreshView(); });
$('tView').addEventListener('input', refreshView);

let drag = null;
cv.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY, yaw, pitch]; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', e => {
  if (!drag || !gt) return;
  yaw = drag[2] + (e.clientX - drag[0]) * 0.005; pitch = Math.max(-1.2, Math.min(1.2, drag[3] - (e.clientY - drag[1]) * 0.005));
  gt.setCamera(eyeOf(sc), yaw, pitch);
});
cv.addEventListener('pointerup', () => { drag = null; });

// --- dose ---
const nf = (v, d = 0) => v.toLocaleString('id-ID', { maximumFractionDigits: d, minimumFractionDigits: d });
const meter = p => `<div class="meter"><i class="${p > 100 ? 'over' : ''}" style="width:${Math.min(100, p)}%"></i></div>`;

$('form').addEventListener('submit', async e => {
  e.preventDefault(); if (busy) return;
  refreshView(); busy = true; $('go').disabled = true;
  const prog = document.querySelector('.progress'), bar = prog.querySelector('.bar'); prog.hidden = false;
  const q = cfg.quality; let seed = 1;
  const est = gt ? (day, ls, pos) => { gt.setLight(day, ls); return gt.fluence(pos, q); }
    : (day, ls, pos) => fluenceRate(sc, day, ls, pos, 250 * q, seed++);
  const t0 = performance.now();
  const res = await integrate(sc, cfg, cfg.covers, est, f => { bar.style.width = (f * 100).toFixed(0) + '%'; });
  const secs = (performance.now() - t0) / 1000;
  prog.hidden = true; busy = false; $('go').disabled = false;
  refreshView(); show(res, secs);
});

function show(res, secs) {
  const k = res.kantong, s = res.spuit;
  const dayShare = r => { let d = 0, t = 0; for (const p of r.series) { d += p.luxDay; t += p.lux; } return t > 0 ? 100 * d / t : 0; };
  const peak = r => Math.max(...r.series.map(p => p.lux));
  const rows = [
    ['Dosis cahaya tampak di dalam wadah', r => nf(r.luxh) + ' lux·jam'],
    ['Dibanding dosis uji ICH Q1B (1,2 juta lux·jam)', r => nf(r.pctLux, 2) + ' %' + meter(r.pctLux)],
    ['Dosis UV dekat 320 sampai 400 nm di dalam wadah', r => nf(r.uvWh, 2) + ' W·jam/m²'],
    ['Dibanding dosis uji ICH Q1B (200 W·jam/m²)', r => nf(r.pctUv, 2) + ' %' + meter(r.pctUv)],
    ['Iluminansi tertinggi', r => nf(peak(r)) + ' lux'],
    ['Bagian yang datang dari jendela', r => nf(dayShare(r), 0) + ' %'],
    ['Jika wadah tanpa pelindung', r => nf(r.luxhOut) + ' lux·jam, ' + nf(r.uvWhOut, 2) + ' W·jam/m² UV'],
  ];
  const kin = cfg.kin;
  if (kin.loss > 0 && kin.dose > 0) rows.push(['Perkiraan kehilangan kadar (orde satu, dari data Anda)', r => {
    const L = firstOrderLoss(kin.basis === 'lux' ? r.luxh : r.uvWh, kin.loss, kin.dose); return L == null ? '-' : nf(100 * L, 2) + ' %'; }]);
  $('resBody').innerHTML = rows.map(([h, f]) => `<tr><th scope="row">${h}</th><td>${f(k)}</td><td>${f(s)}</td></tr>`).join('');
  const x = p => (p.ms - cfg.startMs) / 3600e3 + new Date(cfg.startMs + cfg.tzH * 3600e3).getUTCHours() + new Date(cfg.startMs + cfg.tzH * 3600e3).getUTCMinutes() / 60;
  const night = []; let a = null;
  for (const p of k.series) { if (p.sunEl <= 0 && a == null) a = x(p) - 0.125; if (p.sunEl > 0 && a != null) { night.push([a, x(p) - 0.125]); a = null; } }
  if (a != null) night.push([a, x(k.series[k.series.length - 1]) + 0.125]);
  lineChart($('chart'), [
    { color: '#1f9fbf', points: k.series.map(p => ({ x: x(p), y: p.lux })) },
    { color: '#f2721a', points: s.series.map(p => ({ x: x(p), y: p.lux })) },
  ], { night });
  const paths = gt ? `${(sc && Object.keys(res).length) * (k.series.length + 1)} titik waktu × ${nf(cfg.quality * gt.pathsPerBatch)} jalur cahaya per titik` : 'CPU';
  $('resNote').innerHTML = `Dihitung dalam ${nf(secs, 1)} detik (${paths}). Dosis ICH Q1B adalah dosis paparan untuk <i>uji</i> fotostabilitas, bukan batas aman. Persentase di atas membantu membandingkan: obat yang terbukti peka cahaya pada uji tersebut bisa mulai terpengaruh oleh sebagian kecil dosis itu.`;
  $('results').hidden = false;
}

// --- validation on this GPU ---
$('runVal').addEventListener('click', async () => {
  const out = $('valOut'); if (!gt) { out.textContent = 'GPU tidak dipakai di perangkat ini' + (selfCheck ? ' (' + selfCheck.lines.join('; ') + ')' : '') + '.'; return; }
  busy = true; out.textContent = 'Menjalankan...'; await new Promise(r => setTimeout(r, 30));
  const lines = [`GPU: ${gt.renderer}`, 'Uji mandiri saat halaman dibuka: ' + (selfCheck ? selfCheck.lines.join('; ') : '-')];
  const f = furnaceScene(0.5, 1); gt.setScene(f.sc); gt.setLight(null, 0);
  const Ef = gt.fluence([2, 1.4, 3], 8)[6];
  lines.push(`Ruang tertutup (pantulan 0,5): ${Ef.toFixed(4)} vs ${f.expected.toFixed(4)}, galat ${(100 * (Ef / f.expected - 1)).toFixed(3)} %`);
  const p = panelScene(1); gt.setScene(p.sc); gt.setLight(null, 1);
  for (const pos of [[2, 1.0, 0.8], [0.6, 2.0, 1.3]]) {
    const Ep = gt.fluence(pos, 8)[6], ex = p.expectedAt(pos);
    lines.push(`Panel lampu, sudut ruang ${ex.toFixed(5)} sr: ${Ep.toFixed(5)}, galat ${(100 * (Ep / ex - 1)).toFixed(3)} %`);
  }
  refreshView(); const ms = cfg.startMs + 4 * 3600e3; gt.setLight(dayAt(ms), 1);
  gt.fluence(sc.sensors.kantong.pos, 1); gt.finish();
  const t = performance.now(); const nB = 20; gt.fluence(sc.sensors.kantong.pos, nB); const dt = (performance.now() - t) / 1000;
  lines.push(`Kecepatan (ruang rawat, siang): ${nf(nB * gt.pathsPerBatch / dt / 1e6, 2)} juta jalur/detik`);
  refreshView(); busy = false; out.textContent = lines.join('\n');
  window.__val = lines;
});

refreshView();
requestAnimationFrame(frame);
window.__app = { get sc() { return sc; }, get cfg() { return cfg; }, gt };
