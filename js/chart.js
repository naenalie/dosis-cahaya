// Small hand-rolled SVG line chart (no library).
export function lineChart(svg, series, { night = [], yLabel = 'lux' } = {}) {
  const W = 720, H = 260, L = 56, R = 12, T = 12, B = 30;
  const all = series.flatMap(s => s.points);
  const x0 = Math.min(...all.map(p => p.x)), x1 = Math.max(...all.map(p => p.x));
  let yMax = Math.max(1, ...all.map(p => p.y)); const mag = 10 ** Math.floor(Math.log10(yMax));
  yMax = Math.ceil(yMax / mag) * mag;
  const sx = x => L + (x - x0) / Math.max(1e-9, x1 - x0) * (W - L - R), sy = y => H - B - y / yMax * (H - T - B);
  const fmt = v => v >= 1000 ? (v / 1000).toLocaleString('id-ID') + ' rb' : v.toLocaleString('id-ID');
  let s = '';
  for (const [a, b] of night) s += `<rect x="${sx(a)}" y="${T}" width="${Math.max(0, sx(b) - sx(a))}" height="${H - T - B}" fill="#e7e1d4"/>`;
  for (let i = 0; i <= 4; i++) { const v = yMax * i / 4, y = sy(v); s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#d9d3c5"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`; }
  const span = x1 - x0, step = span > 48 ? 12 : span > 24 ? 6 : 3;
  for (let h = Math.ceil(x0 / step) * step; h <= x1; h += step) s += `<text x="${sx(h)}" y="${H - 10}" text-anchor="middle">${String(((h % 24) + 24) % 24).padStart(2, '0')}:00</text>`;
  s += `<text x="${L}" y="${T + 10}" dx="4">${yLabel}</text>`;
  for (const se of series) s += `<polyline fill="none" stroke="${se.color}" stroke-width="2" points="${se.points.map(p => sx(p.x).toFixed(1) + ',' + sy(p.y).toFixed(1)).join(' ')}"/>`;
  s += `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#1d1c1a"/>`;
  svg.innerHTML = s;
}
