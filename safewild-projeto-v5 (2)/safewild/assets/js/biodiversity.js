// Ocorrências de fauna (GBIF) DENTRO do contorno de um município de MS (IBGE) e de cidades vizinhas.
// Não são registros de atropelamento. Totais vêm da API (facetas), não de amostras.
import { showError, showLoading, showMessage } from './charts/figure.js';
import { renderDashboard, modelFromCity } from './dashboard.js';
import { getJson, pool } from './net.js';
import { spItem } from './speciesui.js';
import { esc } from './util.js';
import { PT } from './names.js';
import { MUNICIPIOS, norm, suggestMs } from './municipios.js';
import { outerRings, fitRings, toWkt, bboxOf, bboxRing, centerOf, km } from './geo.js';

const GBIF = 'https://api.gbif.org/v1/occurrence/search', GBIF_SP = 'https://api.gbif.org/v1/species/';
const IBGE = 'https://servicodados.ibge.gov.br/api', NOMINATIM = 'https://nominatim.openstreetmap.org/search', MS_UF = 50;
const MAX_NEIGHBORS = 4;
const CLASS_PT = { Mammalia: 'Mamíferos', Aves: 'Aves', Reptilia: 'Répteis', Amphibia: 'Anfíbios', Actinopterygii: 'Peixes', Insecta: 'Insetos', Arachnida: 'Aracnídeos' };
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const DEFAULT_MAIN = 'Nova Andradina';
// Vizinhas escolhidas para o projeto (Batayporã e Naviraí) + sugestões da região. Para outra cidade, as mais próximas saem da malha do IBGE.
const PRESET = { [norm(DEFAULT_MAIN)]: { on: ['Batayporã', 'Naviraí'], more: ['Ivinhema', 'Taquarussu', 'Novo Horizonte do Sul', 'Angélica', 'Bataguassu'] } };

const $ = (id) => document.getElementById(id);
const nf = (n) => Number(n).toLocaleString('pt-BR');
const dmy = (iso) => iso.split('-').reverse().join('/');
const figs = () => ['bio-species', 'bio-class', 'bio-year'].map((k) => document.querySelector(`[data-chart="${k}"]`));

export { getJson };

// ---- Contornos (IBGE) ----
let geoP = null;
export function loadGeo() {
  if (geoP) return geoP;
  geoP = (async () => {
    const list = await getJson(`${IBGE}/v1/localidades/estados/${MS_UF}/municipios`);
    const names = new Map(list.map((m) => [String(m.id), m.nome]));
    let gj = null, last;
    for (const v of ['v4', 'v3']) { try { gj = await getJson(`${IBGE}/${v}/malhas/estados/${MS_UF}?formato=application/vnd.geo+json&intrarregiao=municipio&qualidade=minima`); break; } catch (e) { last = e; } }
    if (!gj) throw last;
    const by = new Map();
    for (const f of gj.features || []) {
      const p = f.properties || {}, id = String(p.codarea ?? p.CD_MUN ?? p.codigo ?? ''), name = names.get(id), rings = outerRings(f.geometry);
      if (name && rings.length) by.set(norm(name), { name, rings, center: centerOf(rings) });
    }
    if (by.size < 10) throw new Error('A malha do IBGE veio em formato inesperado.');
    return by;
  })();
  geoP.catch(() => { geoP = null; });
  return geoP;
}
async function osmBox(name) {
  const r = await getJson(`${NOMINATIM}?${new URLSearchParams({ q: `${name}, Mato Grosso do Sul, Brasil`, format: 'jsonv2', limit: '1' })}`);
  const b = r[0]?.boundingbox; return b ? [+b[0], +b[1], +b[2], +b[3]] : null; // [sul, norte, oeste, leste]
}
async function areaOf(name) {
  try { const hit = (await loadGeo()).get(norm(name)); if (hit) return { rings: hit.rings, how: 'contorno oficial do município (IBGE)' }; } catch { /* usa a caixa do OpenStreetMap */ }
  const bb = await osmBox(name);
  return bb ? { rings: [bboxRing(bb)], how: 'caixa aproximada do município (OpenStreetMap)' } : null;
}
export async function nearestTo(name, n = 6) {
  const g = await loadGeo(), me = g.get(norm(name)); if (!me) return [];
  return [...g.values()].filter((x) => x !== me).map((x) => ({ name: x.name, d: km(me.center, x.center) })).sort((a, b) => a.d - b.d).slice(0, n).map((x) => x.name);
}

// ---- Consulta ao GBIF ----
const baseParams = (rings) => new URLSearchParams({ taxonKey: '1', occurrenceStatus: 'PRESENT', hasGeospatialIssue: 'false', geometry: toWkt(rings) });
async function facet(base, name, limit) {
  const d = await getJson(`${GBIF}?${base}&limit=0&facet=${name}&facetLimit=${limit}`);
  return { count: d.count ?? 0, list: (d.facets?.[0]?.counts || []).map((c) => ({ key: c.name, count: c.count })) };
}
export async function queryCity(name) {
  const area = await areaOf(name);
  if (!area) throw new Error(`Não consegui localizar ${name} (IBGE e OpenStreetMap sem resposta).`);
  let rings = fitRings(area.rings, 90), how = area.how;
  const go = async (rs) => { const b = baseParams(rs).toString(); const [sp, cl, yr, mo] = await Promise.all([facet(b, 'speciesKey', 1000), facet(b, 'classKey', 20), facet(b, 'year', 300), facet(b, 'month', 12)]); return { b, sp, cl, yr, mo }; };
  let r;
  try { r = await go(rings); }
  catch (e) {
    if (!/HTTP (400|414|431)/.test(e.message)) throw e;
    rings = [bboxRing(bboxOf(area.rings))]; how = 'caixa aproximada (a consulta com o contorno foi recusada pelo GBIF)'; r = await go(rings);
  }
  const months = Array.from({ length: 12 }, (_, i) => ({ label: MONTHS[i], count: r.mo.list.find((m) => +m.key === i + 1)?.count || 0 }));
  const years = r.yr.list.map((y) => ({ label: String(y.key), count: y.count })).sort((a, b) => a.label.localeCompare(b.label));
  return {
    name, how, count: r.sp.count, center: centerOf(area.rings), fetchedAt: new Date().toISOString().slice(0, 10),
    species: r.sp.list, speciesCut: r.sp.list.length >= 1000, classes: r.cl.list, years, months,
    url: `${GBIF}?${r.b}&limit=20`,
  };
}

// Nomes científicos e populares: poucas chamadas (4 ao mesmo tempo), com cache no navegador. Falha não grava "Táxon" para sempre.
const SKEY = 'safewild:sci';
const CLASSES = { 359: 'Mammalia', 358: 'Reptilia', 212: 'Aves', 131: 'Amphibia', 204: 'Actinopterygii', 216: 'Insecta', 367: 'Arachnida' }; // chaves de classe do GBIF: dispensam consulta
const sciCache = (() => { let m = new Map(); try { m = new Map(Object.entries(JSON.parse(localStorage.getItem(SKEY) || '{}'))); } catch { /* sem cache */ } Object.entries(CLASSES).forEach(([k, v]) => m.set(k, v)); return m; })();
export async function resolveNames(keys) {
  const todo = [...new Set(keys.map(String))].filter((k) => !sciCache.has(k));
  await pool(todo, 4, async (k) => { try { const j = await getJson(`${GBIF_SP}${k}`); const n = j.canonicalName || j.scientificName; if (n) sciCache.set(k, n); } catch { /* tenta de novo na próxima consulta */ } });
  try { localStorage.setItem(SKEY, JSON.stringify(Object.fromEntries(sciCache))); } catch { /* sem armazenamento */ }
  return (k) => sciCache.get(String(k)) || `Táxon ${k}`;
}

// Nomes populares em português (GBIF /vernacularNames), com cache no navegador. PT (names.js) tem prioridade.
const VKEY = 'safewild:vern';
const vern = (() => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem(VKEY) || '{}'))); } catch { return new Map(); } })();
const cap = (t) => { const x = String(t || '').trim().toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };
export async function resolveCommon(keys, nameOf = () => '') {
  const todo = [...new Set(keys)].filter((k) => k != null && !vern.has(String(k)) && !PT[nameOf(k)]);
  await pool(todo, 4, async (k) => {
    try {
      const j = await getJson(`${GBIF_SP}${k}/vernacularNames?limit=100`);
      const por = (j.results || []).filter((v) => /^(por|pt)/i.test(v.language || '') && v.vernacularName);
      vern.set(String(k), cap((por.find((v) => /^br/i.test(v.country || '')) || por[0])?.vernacularName));
    } catch { /* sem resposta: não grava, tenta de novo na próxima consulta */ }
  });
  try { localStorage.setItem(VKEY, JSON.stringify(Object.fromEntries(vern))); } catch { /* sem armazenamento */ }
  return (k, sci) => PT[sci] || vern.get(String(k)) || '';
}

// ---- Apresentação (funções puras) ----
export function summarizeCity(c, nameOf, commonOf = () => '') {
  const sorted = [...c.species].sort((a, b) => b.count - a.count);
  const top = sorted.slice(0, 12).map((s) => ({ key: s.key, label: nameOf(s.key), common: commonOf(s.key, nameOf(s.key)), count: s.count }));
  const sumAll = sorted.reduce((a, s) => a + s.count, 0), sumTop = top.reduce((a, s) => a + s.count, 0);
  const species = top.map(({ label, common, count }) => ({ label: common || label, count }));
  if (sumAll > sumTop) species.push({ label: 'Outras espécies', count: sumAll - sumTop });
  const groups = c.classes.map((g) => { const n = nameOf(g.key); return { label: CLASS_PT[n] || n, count: g.count }; }).sort((a, b) => b.count - a.count);
  const yrs = c.years.map((y) => +y.label);
  return { top, species, groups, firstYear: yrs[0] ?? null, lastYear: yrs.at(-1) ?? null };
}
export function cityCard(c, view, { main, distKm } = {}) {
  const span = view.firstYear ? ` · ${view.firstYear === view.lastYear ? view.firstYear : `${view.firstYear}–${view.lastYear}`}` : '';
  const list = view.top.slice(0, 5).map((s) => spItem(s.common, s.label, s.count)).join('');
  return `<article class="place-card"><header><h4>${esc(c.name)}</h4><span class="status-badge ${main ? 'st-EN' : 'st-DD'}">${main ? 'Cidade principal' : `Vizinha${distKm != null ? ` · ~${Math.round(distKm)} km` : ''}`}</span></header>
    <p class="viz-sub2"><strong>${nf(c.count)}</strong> ocorrências de fauna no GBIF · ${nf(c.species.length)}${c.speciesCut ? '+' : ''} espécies${span}</p>
    <div class="place-cols"><div><h5>Mais registradas</h5>${list ? `<ul class="splist">${list}</ul>` : '<p class="viz-sub2">Nenhuma ocorrência identificada até espécie.</p>'}</div></div>
    <p class="viz-sub2">Área consultada: ${esc(c.how)}. Consulta em ${dmy(c.fetchedAt)}. <a href="${esc(c.url)}" target="_blank" rel="noopener">Ver resposta da API</a></p></article>`;
}
export function compareBars(cities) {
  const max = Math.max(1, ...cities.map((c) => c.count));
  return `<div class="citybars">${cities.map((c) => `<div class="citybars__row"><span>${esc(c.name)}</span><span class="citybars__track"><i style="width:${Math.max(1, (c.count / max) * 100).toFixed(1)}%"></i></span><b>${nf(c.count)}</b></div>`).join('')}</div>`;
}
// Espécies registradas na vizinha e ausentes na principal (por chave do GBIF).
export function onlyInNeighbor(main, nb, n = 8) {
  const have = new Set(main.species.map((s) => s.key));
  return [...nb.species].sort((a, b) => b.count - a.count).filter((s) => !have.has(s.key)).slice(0, n);
}

// ---- Interface ----
const S = { main: DEFAULT_MAIN, neighbors: [], more: [], busy: false };
const msg = (t, err = false) => { const m = $('bio-msg'); m.textContent = t; m.className = err ? 'imp-msg is-error' : 'imp-msg'; };
const findMs = (q) => { const k = norm(q); return MUNICIPIOS.find((n) => norm(n) === k) || (suggestMs(q).length === 1 ? suggestMs(q)[0] : null); };

function chips() {
  const box = $('bio-neighbors'); if (!box) return;
  const all = [...S.neighbors, ...S.more.filter((m) => !S.neighbors.includes(m))];
  box.innerHTML = all.length ? all.map((n) => `<button type="button" class="chip" data-nb="${esc(n)}" aria-pressed="${S.neighbors.includes(n)}">${esc(n)}</button>`).join('') : '<span class="viz-sub2">Nenhuma vizinha selecionada.</span>';
}
async function setMain(name) {
  if (name === S.main && S.ready) return;
  S.main = name; S.ready = true; $('bio-q').value = name;
  const p = PRESET[norm(name)];
  if (p) { S.neighbors = [...p.on]; S.more = [...p.more]; }
  else { try { const near = await nearestTo(name, 6); S.neighbors = near.slice(0, 2); S.more = near.slice(2); } catch { S.neighbors = []; S.more = []; } }
  chips();
}
function addNeighbor(name) {
  if (name === S.main) return msg(`${name} já é a cidade principal.`, true);
  if (S.neighbors.includes(name)) return;
  if (S.neighbors.length >= MAX_NEIGHBORS) return msg(`Compare no máximo ${MAX_NEIGHBORS} vizinhas por vez (desligue uma antes).`, true);
  S.neighbors.push(name); chips(); msg('');
}

function render(main, nbs, nameOf, commonOf) {
  const mv = summarizeCity(main, nameOf, commonOf);
  const distOf = (c) => (main.center && c.center ? km(main.center, c.center) : null);
  const diff = nbs.map((nb) => `<div><h5>${esc(nb.name)}</h5>${(() => { const l = onlyInNeighbor(main, nb); return l.length ? `<ul class="splist">${l.map((s) => spItem(commonOf(s.key, nameOf(s.key)), nameOf(s.key), s.count)).join('')}</ul>` : '<p class="viz-sub2">Nada além do que já aparece na cidade principal.</p>'; })()}</div>`).join('');
  $('bio-cities').innerHTML = `<h4>Resultado da API por cidade</h4>
    <div class="place-grid">${cityCard(main, mv, { main: true })}${nbs.map((c) => cityCard(c, summarizeCity(c, nameOf, commonOf), { distKm: distOf(c) })).join('')}</div>
    ${nbs.length ? `<h4>Ocorrências por cidade</h4>${compareBars([main, ...nbs])}
    <h4>Espécies registradas nas vizinhas que não aparecem em ${esc(main.name)}</h4><p class="viz-sub2">Mostram a fauna da região. Podem ocorrer também em ${esc(main.name)}, mas isto não confirma presença.</p><div class="place-cols">${diff}</div>` : ''}
    <p class="viz-sub2">Cada número é a contagem total devolvida pelo GBIF para a área indicada (só animais, sem problemas geoespaciais sinalizados), não uma amostra. Mais ocorrências não significam mais animais: refletem onde houve mais coleta e observação. Nada aqui é atropelamento.</p>`;
  if (!mv.species.length) { $('viz-bio').hidden = true; $('bio-figs').hidden = false; figs().forEach((f) => showMessage(f, `O GBIF não tem ocorrências identificadas até espécie em ${esc(main.name)}.`, 'n = 0 ocorrências')); return; }
  document.dispatchEvent(new CustomEvent('safewild:species', { detail: { label: main.name, items: [main, ...nbs].flatMap((c) => summarizeCity(c, nameOf, commonOf).top.map((s) => ({ sci: s.label, common: s.common, count: s.count, group: 'Fauna (GBIF)' }))) } }));
  $('bio-figs').hidden = true; $('viz-bio').hidden = false;
  renderDashboard($('viz-bio'), modelFromCity(main, mv, { cities: [main, ...nbs], caption: `n = ${nf(main.count)} · ${main.how} · consulta em ${dmy(main.fetchedAt)} · não são atropelamentos` }), { hideImport: true });
}

async function run() {
  if (S.busy) return; S.busy = true; const btn = $('bio-go'); btn.disabled = true;
  try {
    const typed = $('bio-q').value.trim() || DEFAULT_MAIN, found = findMs(typed);
    if (!found) { msg(`"${typed}" não é um município de Mato Grosso do Sul. Escolha um da lista.`, true); return; }
    await setMain(found);
    $('bio-cities').innerHTML = ''; $('viz-bio').hidden = true; $('bio-figs').hidden = false; figs().forEach(showLoading); msg(`Consultando o GBIF para ${found}${S.neighbors.length ? ` e ${S.neighbors.length} vizinha(s)` : ''}…`);
    const names = [found, ...S.neighbors], res = await Promise.allSettled(names.map(queryCity));
    if (res[0].status === 'rejected') { const m = res[0].reason.message; figs().forEach((f) => showError(f, m, run)); msg(`Falha na consulta: ${m}`, true); return; }
    const main = res[0].value, ok = res.slice(1).filter((x) => x.status === 'fulfilled').map((x) => x.value), failed = res.slice(1).map((x, i) => (x.status === 'rejected' ? names[i + 1] : null)).filter(Boolean);
    const need = [...main.species.sort((a, b) => b.count - a.count).slice(0, 12).map((s) => s.key), ...main.classes.map((c) => c.key)];
    ok.forEach((c) => { need.push(...c.species.sort((a, b) => b.count - a.count).slice(0, 12).map((s) => s.key), ...c.classes.map((x) => x.key), ...onlyInNeighbor(main, c).map((s) => s.key)); });
    const nameOf = await resolveNames(need);
    const commonOf = await resolveCommon(need.filter((k) => !main.classes.some((c) => c.key === k) && !ok.some((c) => c.classes.some((x) => x.key === k))), nameOf);
    render(main, ok, nameOf, commonOf);
    msg(`GBIF: ${nf(main.count)} ocorrências de fauna em ${found}${ok.length ? `; comparadas com ${ok.map((c) => c.name).join(', ')}` : ''}.${failed.length ? ` Não consegui consultar: ${failed.join(', ')}.` : ''}`);
  } catch (e) { msg(`Falha na consulta: ${e.message}`, true); figs().forEach((f) => showError(f, e.message, run)); }
  finally { S.busy = false; btn.disabled = false; }
}

export function initBiodiversity() {
  if (!$('bio-go')) return;
  $('bio-city-list').innerHTML = MUNICIPIOS.map((n) => `<option value="${esc(n)}"></option>`).join('');
  const p = PRESET[norm(DEFAULT_MAIN)]; S.neighbors = [...p.on]; S.more = [...p.more]; S.ready = true; $('bio-q').value = DEFAULT_MAIN; chips();
  figs().forEach((f) => showMessage(f, 'Clique em "Buscar no GBIF" para gerar este gráfico com dados da API.', 'n = aguardando busca'));
  $('bio-go').addEventListener('click', run);
  $('bio-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  $('bio-q').addEventListener('change', () => { const f = findMs($('bio-q').value); if (f) setMain(f); });
  $('bio-neighbors').addEventListener('click', (e) => { const b = e.target.closest('[data-nb]'); if (!b) return; const n = b.dataset.nb; if (S.neighbors.includes(n)) { S.neighbors = S.neighbors.filter((x) => x !== n); chips(); msg(''); } else addNeighbor(n); });
  const add = () => { const f = findMs($('bio-add').value); if (!f) return msg('Escolha uma cidade de Mato Grosso do Sul da lista.', true); if (!S.more.includes(f) && !S.neighbors.includes(f)) S.more.push(f); addNeighbor(f); $('bio-add').value = ''; };
  $('bio-add-go').addEventListener('click', add);
  $('bio-add').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
}
