// Verificação de risco por endereço: geocodifica, procura áreas naturais (OpenStreetMap), fauna próxima (GBIF)
// e cruza com os alertas do banco importado (por coordenada ou por cidade). O índice é um INDICADOR DE ATENÇÃO,
// não uma probabilidade científica: a tela explica de onde vem cada ponto.
import { esc } from './util.js';
import { getJson, resolveNames, resolveCommon, loadGeo } from './biodiversity.js';
import { overpass as post, sleep, pool } from './net.js';
import { spItem } from './speciesui.js';
import { mapHtml, drawMap } from './map.js';
import { dist, nearestRoad } from './places.js';
import { norm } from './municipios.js';
import { km } from './geo.js';

const NOM = 'https://nominatim.openstreetmap.org/search', GBIF = 'https://api.gbif.org/v1/occurrence/search';
const CLS = { Mammalia: 'Mamíferos', Aves: 'Aves', Reptilia: 'Répteis', Amphibia: 'Anfíbios', Actinopterygii: 'Peixes', Insecta: 'Insetos', Arachnida: 'Aracnídeos' };
import { PT } from './names.js';
export { PT };
const AREA_TYPES = [['leisure', 'nature_reserve', 'Reserva natural'], ['boundary', 'protected_area', 'Área protegida'], ['natural', 'wood', 'Mata'], ['landuse', 'forest', 'Floresta'], ['natural', 'wetland', 'Área úmida'], ['natural', 'scrub', 'Vegetação arbustiva'], ['landcover', 'trees', 'Floresta'], ['leisure', 'park', 'Parque']];
const DANGER_M = 400; // rua ou rodovia a até 400 m de mata, ou a 500 m de um alerta com coordenada, vira zona de perigo (vermelho)
const ALERT_M = 500;
export const LEVELS = [{ max: 20, name: 'Baixo', color: '#2EE59D' }, { max: 40, name: 'Moderado', color: '#FFB020' }, { max: 65, name: 'Alto', color: '#FF7A2F' }, { max: 101, name: 'Muito alto', color: '#FF3B5C' }];
const nf = (n) => Number(n).toLocaleString('pt-BR');
const REGION_KM = 150; // alertas de cidades até esta distância entram como contexto regional (peso menor)

// ---- Pontuação (pura, testável) ----
// f: { nearestM, roadNearArea, wildlife (espécies de mamíferos+répteis), coordRecs, cityRecs, crossSpecies }
export function scoreRisk(f) {
  const d = f.nearestM, area = d == null ? 0 : d <= 300 ? 30 : d <= 1000 ? 25 : d <= 2500 ? 18 : d <= 5000 ? 10 : 4;
  const fauna = Math.min(20, Math.round(Math.log10(1 + (f.wildlife || 0)) * 10));
  const road = f.roadNearArea ? 10 : 0;
  const rec = Math.min(30, Math.round(6 * Math.sqrt(f.coordRecs || 0) + 4 * Math.sqrt(f.cityRecs || 0) + 2 * Math.sqrt(f.regionRecs || 0)));
  const cross = Math.min(10, 3 * (f.crossSpecies || 0));
  const factors = [
    { label: 'Mata ou área natural por perto', pts: area, max: 30, text: d == null ? 'Nenhuma área natural encontrada no raio.' : `Mais próxima a cerca de ${d < 1000 ? `${d} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`}.` },
    { label: 'Fauna silvestre registrada na região', pts: fauna, max: 20, text: `${nf(f.wildlife || 0)} espécie(s) de mamíferos e répteis no GBIF dentro do raio.` },
    { label: 'Rodovia grande junto da mata', pts: road, max: 10, text: road ? 'Há rodovia de grande porte a até 500 m de uma área natural (risco de travessia).' : 'Nenhuma rodovia de grande porte colada às áreas naturais encontradas.' },
    { label: 'Alertas do seu banco de dados', pts: rec, max: 30, text: `${nf(f.coordRecs || 0)} por coordenada no raio, ${nf(f.cityRecs || 0)} na mesma cidade ou em cidade dentro do raio e ${nf(f.regionRecs || 0)} em cidades a até ${REGION_KM} km (peso menor).` },
    { label: 'Espécies de alertas de outras regiões', pts: cross, max: 10, text: `${nf(f.crossSpecies || 0)} espécie(s) com alerta fora daqui também são registradas na região.` },
  ];
  const score = Math.min(100, factors.reduce((a, x) => a + x.pts, 0)), lv = LEVELS.find((l) => score < l.max);
  return { score, level: lv.name, color: lv.color, factors };
}

// ---- Serviços ----
async function geocode(q) {
  const base = { format: 'jsonv2', countrycodes: 'br', limit: '1', addressdetails: '1', 'accept-language': 'pt-BR' };
  for (const t of [...new Set([q, q.replace(/\b\d+\b/, '').replace(/\s+/g, ' ').trim()])]) {
    const r = await getJson(`${NOM}?${new URLSearchParams({ ...base, q: t })}`), h = r[0]; if (!h) continue;
    const a = h.address || {}, city = a.city || a.town || a.municipality || a.village || a.city_district || '';
    return { lat: +h.lat, lon: +h.lon, label: h.display_name, short: [a.road, city].filter(Boolean).join(', ') || h.display_name.split(',').slice(0, 2).join(','), city, exact: t === q };
  }
  return null;
}
const ptsOf = (el) => (el.geometry || (el.members || []).flatMap((m) => m.geometry || []) || []).map((g) => [g.lat, g.lon]).concat(el.lat != null && !el.geometry ? [[el.lat, el.lon]] : []);
const thin = (a, n) => (a.length <= n ? a : a.filter((_, i) => i % Math.ceil(a.length / n) === 0));
async function naturalAreas(lat, lon, R) {
  const around = `(around:${R * 1000},${lat},${lon})`, close = `(around:${Math.min(R, 3) * 1000},${lat},${lon})`;
  const areas = await post(`[out:json][timeout:40];(${AREA_TYPES.map(([k, v]) => `nwr${around}["${k}"="${v}"];`).join('')});out geom 200;`);
  const errs = []; let roadEls = [], streetEls = [];
  try { roadEls = (await post(`[out:json][timeout:40];way${around}["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"];out geom 300;`)).elements; } catch (e) { errs.push(`rodovias (${e.message})`); }
  try { streetEls = (await post(`[out:json][timeout:40];way${close}["highway"~"^(unclassified|residential|living_street)$"];out geom 700;`)).elements; } catch (e) { errs.push(`ruas (${e.message})`); }
  const roadPts = roadEls.flatMap(ptsOf);
  const mkLine = (e, n) => ({ name: [e.tags?.ref, e.tags?.name].filter(Boolean).join(' · '), line: thin((e.geometry || []).map((g) => [g.lat, g.lon]), n) });
  const roads = roadEls.map((e) => mkLine(e, 80)).filter((r) => r.line.length > 1), streets = streetEls.map((e) => mkLine(e, 40)).filter((r) => r.line.length > 1);
  const seen = new Set();
  const list = areas.elements.filter((e) => !seen.has(`${e.type}${e.id}`) && seen.add(`${e.type}${e.id}`)).map((e) => {
    const pts = ptsOf(e); if (!pts.length) return null;
    const distM = Math.round(Math.min(...thin(pts, 400).map((p) => dist([lat, lon], p)))), roadM = roadPts.length ? nearestRoad(pts, roadPts) : null;
    const type = (AREA_TYPES.find(([k, v]) => e.tags?.[k] === v) || [0, 0, 'Área natural'])[2];
    const lines = (e.geometry ? [e.geometry] : (e.members || []).map((m) => m.geometry).filter(Boolean)).map((g) => thin(g.map((q) => [q.lat, q.lon]), 100)).filter((l) => l.length > 2).slice(0, 8);
    return { name: e.tags?.name || `${type} sem nome`, type, distM, roadM, lines, pts: thin(pts, 40) };
  }).filter(Boolean).sort((a, b) => a.distM - b.distM);
  // Vias perto de mata: o animal sai da mata e atravessa ali. Marca em vermelho.
  const wild = list.flatMap((a) => a.pts);
  const flag = (r) => { r.nearM = wild.length ? Math.round(Math.min(...thin(r.line, 14).map((p) => Math.min(...wild.map((w) => dist(p, w)))))) : null; return r; };
  const dRoads = roads.map(flag), dStreets = streets.map(flag).filter((r) => r.nearM != null && r.nearM <= DANGER_M);
  return { areas: list.slice(0, 8), shapes: { areas: list.slice(0, 80).map(({ pts, ...a }) => a), roads: dRoads, streets: dStreets }, errs };
}
// Marca em vermelho as vias que cruzam zona de perigo: perto de mata ou perto de alertas do banco (com coordenada).
function markDanger(shapes, pins) {
  const real = (pins || []).filter((p) => !p.approx).map((p) => p.ll);
  const mark = (r) => { const byWild = r.nearM != null && r.nearM <= DANGER_M, byAlert = real.length && thin(r.line, 14).some((p) => real.some((q) => dist(p, q) <= ALERT_M)); r.danger = byWild || !!byAlert; r.why = [byWild && `a ${r.nearM} m de mata (animais atravessam aqui)`, byAlert && 'perto de alerta do seu banco'].filter(Boolean).join(' · '); return r; };
  shapes.roads.forEach(mark); shapes.streets.forEach(mark);
  return shapes.roads.filter((r) => r.danger).length + shapes.streets.length;
}
const boxQ = (lat, lon, R, extra) => { const dLat = R / 110.54, dLon = R / (111.32 * Math.cos((lat * Math.PI) / 180)); return new URLSearchParams({ hasCoordinate: 'true', hasGeospatialIssue: 'false', occurrenceStatus: 'PRESENT', decimalLatitude: `${(lat - dLat).toFixed(5)},${(lat + dLat).toFixed(5)}`, decimalLongitude: `${(lon - dLon).toFixed(5)},${(lon + dLon).toFixed(5)}`, ...extra }); };
async function facet(lat, lon, R, extra, name, limit) { const d = await getJson(`${GBIF}?${boxQ(lat, lon, R, extra)}&limit=0&facet=${name}&facetLimit=${limit}`); return { count: d.count ?? 0, list: (d.facets?.[0]?.counts || []).map((c) => ({ key: c.name, count: c.count })) }; }
async function faunaAround(lat, lon, R) {
  const specs = [[{ taxonKey: '1' }, 'classKey', 12], [{ taxonKey: '1' }, 'year', 80], [{ classKey: '359' }, 'speciesKey', 30], [{ classKey: '358' }, 'speciesKey', 15]];
  const res = await pool(specs, 2, async ([extra, name, lim]) => { try { return await facet(lat, lon, R, extra, name, lim); } catch (e) { return { err: e.message, count: 0, list: [] }; } });
  const errs = [...new Set(res.filter((r) => r.err).map((r) => r.err))];
  if (res.every((r) => r.err)) throw new Error(errs[0]);
  const [cl, yr, ma, re] = res;
  const nameOf = await resolveNames([...cl.list, ...ma.list, ...re.list].map((x) => x.key));
  const commonOf = await resolveCommon([...ma.list, ...re.list].map((x) => x.key), nameOf);
  const sp = (l) => l.map((s) => { const name = nameOf(s.key); return { name, common: commonOf(s.key, name), count: s.count }; });
  const yrs = yr.list.map((y) => ({ label: String(y.key), count: y.count })).sort((a, b) => a.label.localeCompare(b.label));
  return { total: cl.count, classes: cl.list.map((c) => ({ label: CLS[nameOf(c.key)] || nameOf(c.key), count: c.count })), years: yrs, mammals: sp(ma.list), mammalsCut: ma.list.length >= 30, reptiles: sp(re.list), errs };
}

// ---- Cruzamento com os alertas importados ----
const ukey = (name, uf) => `${norm(name)}|${String(uf || '').toUpperCase()}`;
// Centro de uma cidade do banco: malha do IBGE (MS) ou ponto localizado no mapa (Nominatim) para qualquer outra cidade.
const centerFor = (mu, geo, extra) => {
  if (!mu) return null;
  if ((!mu.uf || /^ms$/i.test(mu.uf)) && geo?.get(norm(mu.name))) return geo.get(norm(mu.name)).center;
  return extra?.get(ukey(mu.name, mu.uf)) || null;
};
export function analyzeRecords(data, place, R, geo, local, extra) {
  const spBy = new Map(data.species.map((s) => [s.id, s])), muBy = new Map(data.municipalities.map((m) => [m.id, m])), city = norm(place.city || '');
  const near = [], other = [], region = [];
  for (const r of data.records) {
    const sp = spBy.get(r.speciesId), mu = muBy.get(r.municipalityId), c = r.coordinates;
    const e = { date: r.date, species: sp?.commonName || sp?.scientificName || '?', sci: norm(sp?.scientificName || ''), city: mu?.name || '', uf: mu?.uf || '', how: null, d: null, ll: null, approx: false, same: !!city && !!mu && norm(mu.name) === city };
    if (c && Number.isFinite(+c.lat) && Number.isFinite(+c.lon)) { e.ll = [+c.lat, +c.lon]; e.d = km([place.lat, place.lon], e.ll); e.how = 'coordenada'; }
    else { const cc = centerFor(mu, geo, extra); if (cc) { e.ll = cc; e.approx = true; e.d = km([place.lat, place.lon], cc); e.how = 'centro do município'; } }
    if (e.same || (e.d != null && e.d <= R)) near.push(e); else { other.push(e); if (e.d != null && e.d <= REGION_KM) region.push(e); }
  }
  const cross = new Map();
  for (const e of other) if (e.sci && local.has(e.sci)) { const x = cross.get(e.sci) || { species: e.species, count: 0, origins: new Map() }; x.count += 1; const k = `${e.city}${e.uf ? `/${e.uf}` : ''}`; if (k) x.origins.set(k, e.d); cross.set(e.sci, x); }
  const byD = (a, b) => (a.d ?? 1e9) - (b.d ?? 1e9);
  return { near: near.sort(byD), region: region.sort(byD), cross: [...cross.values()].sort((a, b) => b.count - a.count).map((x) => ({ ...x, origins: [...x.origins] })), pins: [...near, ...region].filter((e) => e.ll).map((e) => ({ ll: e.ll, species: e.species, date: e.date, city: e.city, approx: e.approx })) };
}

// Cidades do banco sem coordenada e fora da malha de MS (ex.: Rondônia): descobre onde ficam pelo Nominatim (1 consulta por segundo, até 15 por vez, com cache).
async function locateCities(data, geo, say) {
  let cache = {}; try { cache = JSON.parse(localStorage.getItem('safewild:geocache') || '{}'); } catch { /* sem cache */ }
  const extra = new Map(), todo = new Map(), needs = new Set(data.records.filter((r) => !(r.coordinates && Number.isFinite(+r.coordinates.lat))).map((r) => r.municipalityId));
  for (const mu of data.municipalities) {
    if (!needs.has(mu.id) || !mu.name || /^n[aã]o informado$/i.test(mu.name) || ((!mu.uf || /^ms$/i.test(mu.uf)) && geo?.get(norm(mu.name)))) continue;
    const k = ukey(mu.name, mu.uf); if (cache[k]) extra.set(k, cache[k]); else if (!(k in cache)) todo.set(k, mu);
  }
  const list = [...todo].slice(0, 15); let i = 0;
  for (const [k, mu] of list) {
    say(`Localizando no mapa as cidades do seu banco (${++i}/${list.length})…`);
    try {
      const q = [mu.name, mu.uf, 'Brasil'].filter(Boolean).join(', '), r = await getJson(`${NOM}?${new URLSearchParams({ format: 'jsonv2', countrycodes: 'br', limit: '1', q })}`);
      if (r[0]) { cache[k] = [+r[0].lat, +r[0].lon]; extra.set(k, cache[k]); } else cache[k] = null;
    } catch { break; }
    await sleep(1100);
  }
  try { localStorage.setItem('safewild:geocache', JSON.stringify(cache)); } catch { /* sem armazenamento */ }
  return extra;
}

export async function assess({ query, coords, radiusKm, data, say = () => {} }) {
  say('Localizando o endereço…');
  const place = coords ? { lat: coords.lat, lon: coords.lon, accuracy: coords.accuracy, label: 'Sua localização', short: 'Sua localização', city: '', exact: true } : await geocode(query);
  if (!place) throw new Error('Não encontrei esse endereço. Tente "rua, número, cidade" ou só o nome da cidade.');
  if (coords) { try { const rv = await getJson(`https://nominatim.openstreetmap.org/reverse?${new URLSearchParams({ format: 'jsonv2', lat: coords.lat, lon: coords.lon, zoom: '18', 'accept-language': 'pt-BR' })}`); const a = rv.address || {}; place.city = a.city || a.town || a.municipality || a.village || a.city_district || ''; place.short = [[a.road, a.house_number].filter(Boolean).join(', '), a.suburb, place.city].filter(Boolean).join(' · ') || place.city || place.short; } catch { /* segue sem cidade */ } }
  say('Procurando matas, rodovias e fauna registrada ao redor…');
  const [areasR, faunaR, geoR] = await Promise.allSettled([naturalAreas(place.lat, place.lon, radiusKm), faunaAround(place.lat, place.lon, radiusKm), loadGeo()]);
  if (areasR.status === 'rejected' && faunaR.status === 'rejected') throw new Error(`Não consegui consultar os serviços (${faunaR.reason.message}).`);
  const nat = areasR.status === 'fulfilled' ? areasR.value : { areas: [], shapes: { areas: [], roads: [], streets: [] }, errs: [] }, areas = nat.areas, gbif = faunaR.status === 'fulfilled' ? faunaR.value : { total: 0, classes: [], years: [], mammals: [], reptiles: [], errs: [] };
  const local = new Set([...gbif.mammals, ...gbif.reptiles].map((s) => norm(s.name)));
  const geoMap = geoR.status === 'fulfilled' ? geoR.value : null;
  const extra = data.records.length ? await locateCities(data, geoMap, say) : new Map();
  const recs = analyzeRecords(data, place, radiusKm, geoMap, local, extra);
  const dangerN = markDanger(nat.shapes, recs.pins);
  const risk = scoreRisk({ nearestM: areas[0]?.distM ?? null, roadNearArea: areas.some((a) => a.roadM != null && a.roadM <= 500), wildlife: gbif.mammals.length + gbif.reptiles.length, coordRecs: recs.near.filter((e) => e.how === 'coordenada').length, cityRecs: recs.near.filter((e) => e.how !== 'coordenada').length, regionRecs: recs.region.length, crossSpecies: recs.cross.length });
  const warn = [areasR.status === 'rejected' && `matas (${areasR.reason.message})`, faunaR.status === 'rejected' && `fauna do GBIF (${faunaR.reason.message})`, ...(nat.errs || []), ...(gbif.errs || []).map((e) => `GBIF (${e})`)].filter(Boolean);
  return { place, radiusKm, areas, dangerN, shapes: nat.shapes, gbif, recs, risk, hasData: data.records.length > 0, warn, at: new Date().toISOString().slice(0, 10) };
}

// ---- Apresentação ----
const fdist = (d) => (d == null ? '' : d < 1 ? '< 1 km' : `~${Math.round(d)} km`);
const gauge = (r) => `<svg class="gauge" viewBox="0 0 180 110" role="img" aria-label="Nível de atenção: ${esc(r.level)}, ${r.score} de 100"><path d="M10 95A80 80 0 0 1 170 95" fill="none" stroke="rgba(159,176,214,.18)" stroke-width="14" stroke-linecap="round"/><path d="M10 95A80 80 0 0 1 170 95" fill="none" stroke="${r.color}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${(r.score / 100) * 251.3} 251.3" style="filter:drop-shadow(0 0 8px ${r.color})"/><text x="90" y="82" text-anchor="middle" class="gauge__n">${r.score}</text><text x="90" y="102" text-anchor="middle" class="gauge__s">de 100</text></svg>`;
export function resultHtml(res) {
  const { risk: r, gbif: g, recs, areas } = res, sp = (l) => l.slice(0, 6).map((s) => spItem(s.common, s.name, s.count)).join('');
  const animals = (g.mammals.length || g.reptiles.length) ? `${g.mammals.length ? `<h5>Mamíferos</h5><ul class="splist">${sp(g.mammals)}</ul>` : ''}${g.reptiles.length ? `<h5>Répteis</h5><ul class="splist">${sp(g.reptiles)}</ul>` : ''}` : `<p class="muted">${(g.errs || []).length || res.warn.some((w) => /GBIF/.test(w)) ? 'Não consegui carregar os animais do GBIF agora (o serviço recusou o pedido).' : 'Nenhum mamífero ou réptil registrado neste raio.'} <button class="linkbtn" type="button" data-risk-retry>Tentar de novo</button></p>`;
  const nearList = recs.near.slice(0, 6).map((e) => `<li><b>${esc(e.species)}</b> <small>${esc(e.date)} · ${esc(e.city || 'cidade não informada')}${e.how === 'coordenada' ? ` · ${fdist(e.d)} do endereço` : e.same ? ' · mesma cidade' : ` · cidade a ${fdist(e.d)}`}</small></li>`).join('');
  const regionList = recs.region.slice(0, 8).map((e) => `<li><b>${esc(e.species)}</b> <small>${esc(e.date)} · ${esc(e.city || 'cidade não informada')}${e.uf ? `/${esc(e.uf)}` : ''} · ${fdist(e.d)}${e.approx ? ' (centro da cidade)' : ''}</small></li>`).join('');
  const cross = recs.cross.slice(0, 6).map((x) => `<li><b>${esc(x.species)}</b> <small>${nf(x.count)} alerta(s) em ${x.origins.slice(0, 3).map(([c, d]) => `${esc(c)}${d != null ? ` (${fdist(d)})` : ''}`).join(', ')}</small></li>`).join('');
  return `<div class="risk" style="--lv:${r.color}"><section class="risk__head"><div class="risk__gauge">${gauge(r)}<p class="risk__lv">${esc(r.level)}</p></div>
    <div><p class="risk__where">${esc(res.place.short)}${res.place.exact ? '' : ' <small>(número não localizado; usei a rua ou a cidade)</small>'}</p>${res.place.accuracy != null ? `<p class="risk__acc">Posição do seu aparelho · precisão de cerca de ${nf(Math.round(res.place.accuracy))} m${res.place.accuracy > 500 ? '. Computadores sem GPS usam Wi-Fi/rede e podem errar por quilômetros; no celular a posição fica bem mais exata.' : '.'}</p>` : ''}
    <p class="risk__lead">Nível de atenção <strong>${esc(r.level.toLowerCase())}</strong> em um raio de ${res.radiusKm} km. É um indicador para você ficar atento, não uma previsão de que algo vai acontecer.</p>
    <ul class="risk__f">${r.factors.map((f) => `<li><span>${esc(f.label)}</span><span class="risk__bar"><i style="width:${(f.pts / f.max) * 100}%"></i></span><b>${f.pts}/${f.max}</b><small>${esc(f.text)}</small></li>`).join('')}</ul></div></section>
    ${res.warn.length ? `<p class="note">Parte da consulta falhou e o índice ficou incompleto: ${res.warn.map(esc).join('; ')}. <button class="linkbtn" type="button" data-risk-retry>Tentar de novo</button></p>` : ''}
    ${mapHtml(res)}
    <div class="risk__cols">
      <section><h4>Matas e áreas naturais perto</h4>${areas.length ? `<ul>${areas.slice(0, 5).map((a) => `<li><b>${esc(a.name)}</b> <small>${esc(a.type)} · ${a.distM < 1000 ? `${a.distM} m` : `${(a.distM / 1000).toFixed(1).replace('.', ',')} km`}${a.roadM != null && a.roadM <= 500 ? ' · rodovia a até 500 m' : ''}</small></li>`).join('')}</ul>` : '<p class="muted">Nenhuma encontrada no raio (OpenStreetMap).</p>'}</section>
      <section><h4>Animais que podem aparecer</h4><p class="muted">Mamíferos e répteis registrados no raio (GBIF). Presença não confirma que passam na sua rua.</p>${animals}</section>
      <section><h4>Alertas do seu banco de dados</h4>${!res.hasData ? '<p class="muted">Nenhum banco importado ainda. <button class="linkbtn" type="button" data-open-import>Importar dados</button> para somar os alertas ao índice.</p>' : nearList ? `<ul>${nearList}</ul>` : '<p class="muted">Nenhum alerta importado dentro do raio ou na mesma cidade.</p>'}</section>
      <section><h4>Alertas em cidades próximas (até ${REGION_KM} km)</h4>${!res.hasData ? '<p class="muted">Sem banco importado.</p>' : regionList ? `<ul>${regionList}</ul><p class="muted">Cidades fora do raio, mas perto o bastante para a fauna circular. Entram no índice com peso menor.</p>` : '<p class="muted">Nenhum alerta de cidades próximas, ou o banco não tem a localização delas.</p>'}</section>
      <section><h4>De outras regiões, mas presentes aqui</h4>${!res.hasData ? '<p class="muted">Com um banco importado, comparo as espécies de alertas de outras cidades e estados com as registradas aqui.</p>' : cross ? `<ul>${cross}</ul>` : '<p class="muted">Nenhuma espécie de alertas de fora aparece entre os mamíferos e répteis registrados aqui.</p>'}</section>
    </div>
    <section class="risk__tips"><h4>Se encontrar um animal silvestre</h4><p>Não se aproxime nem toque, principalmente se estiver manso demais, desorientado ou agressivo: mamíferos silvestres podem transmitir raiva. Mantenha crianças e animais de estimação dentro de casa e ligue para o Corpo de Bombeiros (193) ou para a vigilância em saúde da sua cidade. Se houver mordida ou arranhão, lave com água e sabão e procure uma unidade de saúde.</p></section>
    <p class="risk__foot">Fontes: ${nf(g.total)} ocorrências do GBIF, áreas do OpenStreetMap${res.hasData ? ' e o banco importado' : ''}. Consulta em ${res.at.split('-').reverse().join('/')}. Mais registros indicam onde houve coleta, observação ou notificação.</p></div>`;
}

// Pega a posição do aparelho com a melhor precisão possível: acompanha o GPS por alguns segundos e fica com a leitura mais exata.
function locate(say) {
  return new Promise((ok, fail) => {
    if (!navigator.geolocation) return fail(new Error('Este navegador não oferece localização. Digite o endereço.'));
    if (window.isSecureContext === false) return fail(new Error('O navegador só libera a localização em página segura (https) ou em localhost. Digite o endereço.'));
    let best = null, lastErr = null, done = false, id;
    const end = () => { if (done) return; done = true; navigator.geolocation.clearWatch(id); clearTimeout(t); if (best) ok(best); else fail(lastErr?.code === 1 ? new Error('A localização está bloqueada. Clique no cadeado ao lado do endereço do site, permita "Localização" e tente de novo.') : new Error('Não consegui obter a localização (sem sinal de GPS/rede). Digite o endereço.')); };
    const t = setTimeout(end, 15000);
    id = navigator.geolocation.watchPosition((p) => {
      const c = p.coords; if (!best || c.accuracy < best.accuracy) best = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy };
      say(`Buscando a sua posição exata… precisão atual ~${Math.round(best.accuracy)} m`);
      if (best.accuracy <= 25) end();
    }, (e) => { lastErr = e; if (e.code === 1) end(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  });
}

export function initRisk({ getData, onResult }) {
  const $ = (id) => document.getElementById(id), form = $('risk-form'); if (!form) return;
  const say = (t, err = false) => { const m = $('risk-msg'); m.textContent = t; m.className = err ? 'risk-msg is-error' : 'risk-msg'; };
  let busy = false, lastCoords = null;
  const run = async (coords) => {
    if (busy) return; const query = $('risk-q').value.trim();
    if (!coords && !query) return say('Digite um endereço (rua, número e cidade) ou use a sua localização.', true);
    busy = true; lastCoords = coords; $('risk-go').disabled = true; $('risk-geo').disabled = true; $('risk-out').innerHTML = '<div class="risk-load" aria-hidden="true"><i></i><i></i><i></i></div>';
    try { const res = await assess({ query, coords, radiusKm: +$('risk-r').value, data: getData(), say }); $('risk-out').innerHTML = resultHtml(res); say(''); drawMap($('risk-out'), res); onResult(res); document.dispatchEvent(new CustomEvent('safewild:species', { detail: { label: res.place.city || res.place.short, items: [...res.gbif.mammals.map((s) => ({ ...s, sci: s.name, group: 'Mamíferos' })), ...res.gbif.reptiles.map((s) => ({ ...s, sci: s.name, group: 'Répteis' }))] } })); }
    catch (e) { $('risk-out').innerHTML = ''; say(e instanceof TypeError ? 'Sem conexão com os serviços de mapa. Confira a internet ou bloqueadores.' : e.message, true); }
    finally { busy = false; $('risk-go').disabled = false; $('risk-geo').disabled = false; }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); run(null); });
  $('risk-out').addEventListener('click', (e) => { if (e.target.closest('[data-risk-retry]')) run(lastCoords); });
  $('risk-geo').addEventListener('click', async () => {
    if (busy) return; $('risk-geo').disabled = true; say('Pedindo a sua localização… permita o acesso no navegador.');
    try { const c = await locate(say); $('risk-geo').disabled = false; $('risk-q').value = ''; run(c); }
    catch (e) { $('risk-geo').disabled = false; say(e.message, true); }
  });
}
