// Locais próximos a uma cidade (OpenStreetMap) + ocorrências de fauna e flora (GBIF).
// "Ponto de atenção" = rodovia de grande porte perto de área natural. NÃO mede atropelamentos.
import { esc } from './util.js';
import { getRawForDraft, writeDraft } from './data.js';
import { getJson as json, overpass as ovp, pool } from './net.js';
import { spItem } from './speciesui.js';
import { PT } from './names.js';

const $ = (id) => document.getElementById(id);
const NOMINATIM = 'https://nominatim.openstreetmap.org/search', GBIF = 'https://api.gbif.org/v1/occurrence/search';
const NEAR_M = 500, MAX_PLACES = 6;
const TYPES = [['leisure', 'nature_reserve', 'Reserva natural'], ['boundary', 'protected_area', 'Área protegida'], ['natural', 'wood', 'Mata'], ['landuse', 'forest', 'Floresta'], ['natural', 'wetland', 'Área úmida'], ['leisure', 'park', 'Parque']];
let found = [], city = '', onChange = () => {};

const typeOf = (tags = {}) => (TYPES.find(([k, v]) => tags[k] === v) || [0, 0, 'Área natural'])[2];
const ptsOf = (el) => (el.geometry || (el.members || []).flatMap((m) => m.geometry || [])).map((g) => [g.lat, g.lon]);
const thin = (a, n) => (a.length <= n ? a : a.filter((_, i) => i % Math.ceil(a.length / n) === 0));
export function dist(a, b) { const dy = (a[0] - b[0]) * 110540, dx = (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180); return Math.hypot(dx, dy); }
export function nearestRoad(areaPts, roadPts) {
  if (!areaPts.length || !roadPts.length) return null;
  let best = Infinity; for (const p of thin(areaPts, 150)) for (const r of thin(roadPts, 1000)) { const d = dist(p, r); if (d < best) best = d; }
  return Math.round(best);
}
const setMsg = (t, err = false) => { const m = $('pl-msg'); m.textContent = t; m.className = err ? 'imp-msg is-error' : 'imp-msg'; };
const overpass = ovp;

async function gbif(bbox, taxonKey) {
  const [s, w, n, e] = bbox, p = new URLSearchParams({ taxonKey, hasCoordinate: 'true', limit: '300', decimalLatitude: `${s},${n}`, decimalLongitude: `${w},${e}` });
  const d = await json(`${GBIF}?${p}`), m = new Map();
  for (const r of d.results || []) if (r.species) m.set(r.species, (m.get(r.species) || 0) + 1);
  return { total: d.count || 0, sample: (d.results || []).length, top: [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8) };
}

async function search() {
  const q = $('pl-city').value.trim(), R = +$('pl-radius').value * 1000, btn = $('pl-go');
  if (!q) return setMsg('Digite uma cidade.', true);
  btn.disabled = true; $('pl-results').innerHTML = ''; found = [];
  try {
    setMsg('Localizando a cidade…');
    const g = (await json(`${NOMINATIM}?${new URLSearchParams({ format: 'jsonv2', q, countrycodes: 'br', limit: '1' })}`))[0];
    if (!g) return setMsg('Cidade não encontrada. Tente "Cidade, UF".', true);
    city = g.display_name.split(',')[0]; const lat = +g.lat, lon = +g.lon;
    setMsg(`Buscando áreas naturais e rodovias em ${R / 1000} km de ${city}…`);
    const around = `(around:${R},${lat},${lon})`;
    const areas = await overpass(`[out:json][timeout:30];(${TYPES.map(([k, v]) => `nwr${around}["${k}"="${v}"];`).join('')});out geom 25;`);
    const roads = await overpass(`[out:json][timeout:30];way${around}["highway"~"^(motorway|trunk|primary|secondary)$"];out geom 80;`);
    const roadPts = roads.elements.flatMap(ptsOf), seen = new Set();
    const list = areas.elements.filter((el) => !seen.has(`${el.type}${el.id}`) && seen.add(`${el.type}${el.id}`)).map((el) => {
      const pts = ptsOf(el); if (!pts.length) return null;
      const la = pts.map((x) => x[0]), lo = pts.map((x) => x[1]), d = nearestRoad(pts, roadPts);
      return { id: `pl-${el.type}${el.id}`, name: el.tags?.name || 'Área natural sem nome', type: typeOf(el.tags), city, center: [(Math.min(...la) + Math.max(...la)) / 2, (Math.min(...lo) + Math.max(...lo)) / 2], bbox: [Math.min(...la), Math.min(...lo), Math.max(...la), Math.max(...lo)], nearestRoadM: d, roadFlag: d != null && d <= NEAR_M };
    }).filter(Boolean).sort((a, b) => (b.roadFlag - a.roadFlag) || ((a.nearestRoadM ?? 1e9) - (b.nearestRoadM ?? 1e9))).slice(0, MAX_PLACES);
    if (!list.length) return setMsg('Nenhuma área natural encontrada nesse raio segundo o OpenStreetMap.');
    setMsg('Consultando ocorrências de fauna e flora no GBIF…');
    found = await pool(list, 2, async (p) => ({ ...p, fauna: await gbif(p.bbox, 1), flora: await gbif(p.bbox, 6), source: 'OpenStreetMap (Overpass) e GBIF', fetchedAt: new Date().toISOString().slice(0, 10) }));
    $('pl-results').innerHTML = found.map((p, i) => placeCard(p, `<button class="btn btn--ghost" type="button" data-pl-reg="${i}">Registrar este local</button>`)).join('');
    setMsg(`${found.length} local(is) encontrado(s) perto de ${city}. Registre os que quiser guardar.`);
  } catch (e) {
    setMsg(e instanceof TypeError ? 'Não foi possível acessar as APIs (sem internet ou acesso bloqueado).' : `Falha na consulta (${e.message}). Já tentei de novo e em outros servidores; os serviços públicos limitam pedidos, aguarde um minuto e tente outra vez.`, true);
  } finally { btn.disabled = false; }
}

const list = (x, fauna) => (x.top.length ? `<ul class="splist">${x.top.slice(0, 5).map((s) => spItem(fauna ? PT[s.name] || '' : '', s.name, s.count, !fauna)).join('')}</ul>` : '<p class="viz-sub2">Nenhuma ocorrência com espécie na amostra.</p>');
const roadLine = (p) => (p.nearestRoadM == null ? 'Nenhuma rodovia de grande porte encontrada no raio buscado.' : `Rodovia de grande porte a cerca de ${p.nearestRoadM} m.`);
function placeCard(p, action) {
  return `<article class="place-card"><header><h4>${esc(p.name)}</h4><span class="status-badge ${p.roadFlag ? 'st-EN' : 'st-DD'}">${p.roadFlag ? 'Ponto de atenção' : 'Sem via próxima'}</span></header>
    <p class="viz-sub2">${esc(p.type)} · ${esc(p.city || '')} · ${esc(roadLine(p))}</p>
    <div class="place-cols"><div><h5>Fauna <small>${(p.fauna.total).toLocaleString('pt-BR')} ocorrências</small></h5>${list(p.fauna, true)}</div><div><h5>Flora <small>${(p.flora.total).toLocaleString('pt-BR')} ocorrências</small></h5>${list(p.flora, false)}</div></div>
    <p class="viz-sub2">Ocorrências do GBIF dentro da caixa da área (amostra de até 300 por grupo). Não são atropelamentos. Consulta: ${esc(p.fetchedAt || '')}.</p>${action}</article>`;
}

export function renderRegistered(places = []) {
  const box = $('pl-registered'); if (!box) return;
  box.innerHTML = places.length ? `<h4>Locais registrados (${places.length})</h4><div class="place-grid">${places.map((p) => placeCard({ ...p, fauna: p.fauna || { total: 0, top: [] }, flora: p.flora || { total: 0, top: [] } }, '')).join('')}</div>` : '';
}
async function register(i) {
  const p = found[i]; if (!p) return;
  try {
    const raw = await getRawForDraft(); raw.places = [...raw.places.filter((x) => x.id !== p.id), p]; writeDraft(raw);
    $('draft-banner').hidden = false; onChange(); setMsg(`"${p.name}" registrado como rascunho. Para valer para todos, publique pelo /admin/.`);
  } catch (e) { setMsg(`Não foi possível registrar (${e.message}).`, true); }
}
export function initPlaces(cb) {
  onChange = cb; if (!$('pl-go')) return;
  $('pl-go').addEventListener('click', search);
  $('pl-city').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  $('pl-results').addEventListener('click', (e) => { const b = e.target.closest('[data-pl-reg]'); if (b) register(+b.dataset.plReg); });
}
