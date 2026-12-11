// Geometria pura (sem navegador): contorno de município → filtro WKT do GBIF. x = longitude, y = latitude.
export const ringArea = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s / 2; };
export const ccw = (r) => (ringArea(r) < 0 ? [...r].reverse() : r); // o GBIF exige anel anti-horário (horário = mundo inteiro menos o polígono)
const isClosed = (r) => r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1];
const close = (r) => (isClosed(r) ? r : [...r, r[0]]);

function dist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  if (!len) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
// Douglas-Peucker iterativo (não estoura a pilha em contornos grandes).
export function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) { const d = dist(pts[i], pts[a], pts[b]); if (d > m) { m = d; k = i; } }
    if (k > 0 && m > tol) { keep[k] = 1; st.push([a, k], [k, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
export function simplifyRing(ring, tol) {
  const open = isClosed(ring) ? ring.slice(0, -1) : ring, s = simplify(open, tol);
  return s.length >= 3 ? close(s) : close(open);
}

// Anéis externos de um GeoJSON (Feature, FeatureCollection, Polygon ou MultiPolygon). Buracos são ignorados.
export function outerRings(g) {
  if (!g) return [];
  if (g.type === 'FeatureCollection') return (g.features || []).flatMap((f) => outerRings(f.geometry));
  if (g.type === 'Feature') return outerRings(g.geometry);
  if (g.type === 'Polygon') return g.coordinates?.[0] ? [g.coordinates[0]] : [];
  if (g.type === 'MultiPolygon') return (g.coordinates || []).map((p) => p[0]).filter(Boolean);
  return [];
}
// Reduz o contorno a no máximo `max` pontos (a URL da API tem limite) e deixa os anéis anti-horários.
export function fitRings(rings, max = 90) {
  if (!rings.length) return [];
  const big = Math.max(...rings.map((r) => Math.abs(ringArea(r))));
  const rs = rings.filter((r) => Math.abs(ringArea(r)) >= big * 0.01); // descarta ilhotas minúsculas
  let tol = 0.0005, out = rs;
  for (let k = 0; k < 25; k++) { out = rs.map((r) => simplifyRing(r, tol)); if (out.reduce((n, r) => n + r.length, 0) <= max) break; tol *= 1.6; }
  return out.map(ccw);
}
const pt = (p) => `${(+p[0]).toFixed(5)} ${(+p[1]).toFixed(5)}`;
export const toWkt = (rings) => (rings.length === 1 ? `POLYGON((${rings[0].map(pt).join(', ')}))` : `MULTIPOLYGON(${rings.map((r) => `((${r.map(pt).join(', ')}))`).join(', ')})`);

export function bboxOf(rings) {
  const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
  return [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)]; // [sul, norte, oeste, leste]
}
export const bboxRing = ([s, n, w, e]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
export const centerOf = (rings) => { const [s, n, w, e] = bboxOf(rings); return [(s + n) / 2, (w + e) / 2]; }; // [lat, lon]
export function km(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180, dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
