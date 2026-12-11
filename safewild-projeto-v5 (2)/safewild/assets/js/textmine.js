// Extrator de texto livre: acha espécies, cidades, datas e coordenadas em texto corrido (PDF, Word, TXT...)
// e devolve (1) linhas no mesmo formato de uma planilha, para entrar no fluxo normal do importador, e
// (2) um resumo ("12 espécies: 7 mamíferos…"). Não inventa nada: só aceita o que está escrito no texto.
//  - Espécies: nomes populares do dicionário abaixo (+ os de risk.js) e nomes científicos. Nome científico fora do
//    dicionário só vale se o GBIF confirmar (match exato, reino Animalia); sem internet fica como "não validado" e é ignorado.
//  - Cada menção de espécie vira uma linha. Data e cidade vêm do próprio trecho; se faltarem, herdam do trecho anterior
//    (ex.: um título "Registros de março de 2025"); se ainda faltar, usa a "data padrão" informada. O resumo conta cada caso.
import { PT } from './risk.js';
import { findCities, hasMsContext, norm } from './municipios.js';

const GBIF_MATCH = 'https://api.gbif.org/v1/species/match';
const GROUP_PT = { Mammalia: 'Mamíferos', Aves: 'Aves', Reptilia: 'Répteis', Amphibia: 'Anfíbios', Actinopterygii: 'Peixes', Insecta: 'Insetos', Arachnida: 'Aracnídeos' };
const REPTILES = new Set(['Caiman yacare', 'Salvator merianae', 'Eunectes murinus', 'Crotalus durissus', 'Boa constrictor', 'Iguana iguana', 'Bothrops alternatus', 'Micrurus frontalis']);
// Espécies extras (além de PT em risk.js): escolhas minhas; confira e ajuste.
const EXTRA = {
  'Desmodus rotundus': ['Morcego-vampiro'], 'Callithrix penicillata': ['Sagui-de-tufos-pretos', 'Sagui'], 'Mazama americana': ['Veado-mateiro'],
  'Ozotoceros bezoarticus': ['Veado-campeiro'], 'Bothrops alternatus': ['Urutu'], 'Micrurus frontalis': ['Coral-verdadeira'],
};
const ALIAS = { 'Nasua nasua': ['coati', 'quati'], 'Cerdocyon thous': ['cachorro-do-mato'], 'Pecari tajacu': ['caititu'], 'Chrysocyon brachyurus': ['lobo guará'], 'Sapajus cay': ['macaco prego'] };
const SINGLE_AMBIG = new Set(['cascavel']); // também é cidade (PR): só vale em minúscula, como nome de animal

const ENTRIES = (() => {
  const m = new Map();
  const add = (sci, name) => { const e = m.get(sci) || { sci, names: new Set() }; if (name) e.names.add(name); m.set(sci, e); };
  Object.entries(PT).forEach(([s, n]) => add(s, n));
  Object.entries(EXTRA).forEach(([s, ns]) => ns.forEach((n) => add(s, n)));
  Object.entries(ALIAS).forEach(([s, ns]) => ns.forEach((n) => add(s, n)));
  return [...m.values()].map((e) => {
    const keys = new Set();
    [...e.names].forEach((n) => {
      const k = norm(n); if (!k) return; keys.add(k); keys.add(`${k}s`);
      if (k.endsWith('l')) keys.add(`${k.slice(0, -1)}is`); if (k.endsWith('ao')) keys.add(`${k.slice(0, -2)}oes`); if (k.endsWith('r')) keys.add(`${k}es`);
    });
    return { sci: e.sci, sciKey: norm(e.sci), common: PT[e.sci] || [...e.names][0], keys: [...keys], group: REPTILES.has(e.sci) ? 'Répteis' : 'Mamíferos' };
  });
})();

const MONTHS = { janeiro: 1, jan: 1, fevereiro: 2, fev: 2, marco: 3, mar: 3, abril: 4, abr: 4, maio: 5, mai: 5, junho: 6, jun: 6, julho: 7, jul: 7, agosto: 8, ago: 8, setembro: 9, set: 9, outubro: 10, out: 10, novembro: 11, nov: 11, dezembro: 12, dez: 12 };
const MON = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const STATES = { 'mato grosso do sul': 'MS', 'mato grosso': 'MT', 'minas gerais': 'MG', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', 'rio de janeiro': 'RJ', 'santa catarina': 'SC', 'sao paulo': 'SP', 'espirito santo': 'ES', 'distrito federal': 'DF', acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', goias: 'GO', maranhao: 'MA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI', rondonia: 'RO', roraima: 'RR', sergipe: 'SE', tocantins: 'TO' };
const STATE_KEYS = Object.keys(STATES).sort((a, b) => b.length - a.length);
const UFS = 'AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO';
const CITY_UF = new RegExp(`([A-ZÀ-Ý][\\p{L}'’]+(?:\\s+(?:d[aeo]s?\\s+)?[A-ZÀ-Ý][\\p{L}'’]+){0,3})\\s*(?:\\/|-|–|\\()\\s*(${UFS})\\b`, 'gu');
const LEAD = new Set(['em', 'no', 'na', 'nos', 'nas', 'de', 'do', 'da', 'entre', 'perto', 'cidade', 'município', 'municipio', 'região', 'regiao', 'zona', 'área', 'area', 'bairro', 'rodovia', 'segundo', 'foram', 'foi', 'houve', 'também', 'tambem', 'onde', 'ainda', 'além', 'alem', 'após', 'apos', 'durante', 'quando']);
const strip = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---------- datas, coordenadas, lugares ----------
const okYear = (y) => y >= 1990 && y <= 2100;
const p2 = (n) => String(n).padStart(2, '0');
export function findDates(text) {
  let t = strip(text); const out = [];
  const take = (re, f) => { t = t.replace(re, (...a) => { const d = f(a); if (d) out.push(d); return d ? ' '.repeat(a[0].length) : a[0]; }); };
  take(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (a) => (okYear(+a[1]) && +a[2] >= 1 && +a[2] <= 12 && +a[3] >= 1 && +a[3] <= 31 ? `${a[1]}-${a[2]}-${a[3]}` : null));
  take(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/g, (a) => (okYear(+a[3]) && +a[2] >= 1 && +a[2] <= 12 && +a[1] >= 1 && +a[1] <= 31 ? `${a[3]}-${p2(a[2])}-${p2(a[1])}` : null));
  take(new RegExp(`\\b(\\d{1,2})(?:o|º)?\\s*(?:de\\s+)?(${MON})\\.?\\s*(?:de|,|/)?\\s*(\\d{4})\\b`, 'g'), (a) => (okYear(+a[3]) && +a[1] >= 1 && +a[1] <= 31 ? `${a[3]}-${p2(MONTHS[a[2]])}-${p2(a[1])}` : null));
  take(new RegExp(`\\b(${MON})\\.?\\s*(?:de|/)?\\s*(\\d{4})\\b`, 'g'), (a) => (okYear(+a[2]) ? `${a[2]}-${p2(MONTHS[a[1]])}` : null));
  take(/\b(0?[1-9]|1[0-2])\/(\d{4})\b/g, (a) => (okYear(+a[2]) ? `${a[2]}-${p2(a[1])}` : null));
  return out;
}
const dec = (s) => parseFloat(String(s).replace(',', '.'));
export function findCoords(text) {
  const out = [];
  for (const m of text.matchAll(/(-\s?\d{1,2}[.,]\d{3,})\s*(?:[;,]|\s)\s*(-\s?\d{1,3}[.,]\d{3,})/g)) { const la = dec(m[1].replace(/\s/g, '')), lo = dec(m[2].replace(/\s/g, '')); if (la >= -35 && la <= 6 && lo >= -75 && lo <= -30) out.push({ lat: la, lon: lo }); }
  const dms = /(\d{1,2})\s*[°º]\s*(\d{1,2})\s*['′]\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:["″]|'')?)?\s*([NSLEOW])\b[\s,;]*(\d{1,3})\s*[°º]\s*(\d{1,2})\s*['′]\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:["″]|'')?)?\s*([NSLEOW])\b/gi;
  for (const m of text.matchAll(dms)) {
    const v = (d, mi, s, h) => { const x = +d + +mi / 60 + (s ? dec(s) / 3600 : 0); return /[SOW]/i.test(h) ? -x : x; };
    const la = v(m[1], m[2], m[3], m[4]), lo = v(m[5], m[6], m[7], m[8]); if (la >= -35 && la <= 6 && lo >= -75 && lo <= -30) out.push({ lat: +la.toFixed(5), lon: +lo.toFixed(5) });
  }
  return out;
}
function findPlace(block, ctx) {
  const ms = findCities(block, { ambiguous: hasMsContext(block) || ctx.uf === 'MS' });
  if (ms.length) return { city: ms[0], uf: 'MS' };
  for (const m of block.matchAll(CITY_UF)) {
    const toks = m[1].split(/\s+/); while (toks.length && LEAD.has(strip(toks[0]))) toks.shift();
    if (toks.length) return { city: toks.join(' '), uf: m[2] };
  }
  let t = ` ${norm(block)} `;
  for (const k of STATE_KEYS) if (t.includes(` ${k} `)) return { city: '', uf: STATES[k] };
  if (/\bPará\b/.test(block)) return { city: '', uf: 'PA' };
  return null;
}

// ---------- espécies ----------
function commonHits(block) {
  const n = ` ${norm(block)} `, hits = [];
  for (const e of ENTRIES) {
    if (n.includes(` ${e.sciKey} `)) { hits.push({ ...e, via: 'científico' }); continue; }
    const k = e.keys.find((x) => n.includes(` ${x} `)); if (!k) continue;
    if (SINGLE_AMBIG.has(k.replace(/s$/, '')) && !new RegExp(`\\b${k.replace(/s$/, '')}s?\\b`).test(block)) continue;
    hits.push({ ...e, via: 'popular' });
  }
  return hits;
}
const gbifCache = new Map();
async function gbifCheck(name) {
  if (gbifCache.has(name)) return gbifCache.get(name);
  let r = null;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(`${GBIF_MATCH}?${new URLSearchParams({ name, kingdom: 'Animalia', strict: 'true' })}`, { signal: ctl.signal }); clearTimeout(t);
    if (res.ok) { const j = await res.json(); r = j.matchType === 'EXACT' && ['SPECIES', 'SUBSPECIES'].includes(j.rank) && j.kingdom === 'Animalia' ? { sci: j.species || j.canonicalName || name, group: GROUP_PT[j.class] || j.class || '' } : { none: true }; }
  } catch { r = null; }
  if (r) gbifCache.set(name, r); return r;
}
// Candidatos a nome científico fora do dicionário. O gênero nunca aparece em minúscula no texto (isso descarta "Segundo relatório…").
function sciCandidates(text) {
  const lower = new Set((text.match(/\b[a-zà-ú]{4,}\b/g) || [])), cnt = new Map();
  for (const m of text.matchAll(/\b([A-Z][a-z]{3,}) ([a-z]{3,})\b/g)) { if (lower.has(m[1].toLowerCase())) continue; const k = `${m[1]} ${m[2]}`; cnt.set(k, (cnt.get(k) || 0) + 1); }
  const known = new Set(ENTRIES.map((e) => e.sciKey));
  return [...cnt.entries()].filter(([k]) => !known.has(norm(k))).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k]) => k);
}
async function validateAll(names, progress) {
  const ok = new Map(); let i = 0, done = 0;
  const worker = async () => { while (i < names.length) { const n = names[i++]; const r = await gbifCheck(n); if (r && !r.none) ok.set(n, r); progress?.(`Validando nomes científicos no GBIF (${++done}/${names.length})…`); } };
  await Promise.all(Array.from({ length: Math.min(6, names.length) }, worker));
  return { ok, offline: names.length > 0 && names.every((n) => gbifCache.get(n) == null) };
}

// ---------- blocos ----------
function blocks(text) {
  const out = [];
  for (const line of text.split(/\n+/)) {
    const l = line.trim(); if (!l) continue;
    if (l.length <= 380) { out.push(l); continue; }
    l.split(/(?<=[.!?;])\s+(?=[A-ZÀ-Ý0-9])/).forEach((s) => s.trim() && out.push(s.trim()));
  }
  return out;
}

export async function mineText(text, { defaultDate = '', progress, validate = true } = {}) {
  const bl = blocks(text), notes = [];
  // 1) nomes científicos fora do dicionário (GBIF)
  let extra = new Map(), offline = false;
  if (validate) { const c = sciCandidates(text); if (c.length) { const v = await validateAll(c, progress); extra = v.ok; offline = v.offline; } }
  if (offline) notes.push('sem acesso ao GBIF: nomes científicos fora do dicionário não foram validados e foram ignorados');
  const extraRe = [...extra.keys()].map((k) => ({ k, re: new RegExp(`\\b${k.replace(' ', '\\s+')}\\b`) }));
  // 2) varredura trecho a trecho
  const rows = [], carry = { date: null, city: '', uf: '' }, seenSp = new Map(), cities = new Map(), dates = new Set(), coords = [];
  const origin = { proprio: 0, herdada: 0, padrao: 0, nenhuma: 0 };
  progress?.('Procurando espécies, cidades e datas no texto…');
  for (const b of bl) {
    const d = findDates(b), co = findCoords(b), pl = findPlace(b, carry);
    const hits = commonHits(b);
    extraRe.forEach(({ k, re }) => { if (re.test(b)) { const v = extra.get(k); hits.push({ sci: v.sci, sciKey: norm(v.sci), common: '', group: v.group, via: 'científico' }); } });
    if (d.length) d.forEach((x) => dates.add(x));
    if (!hits.length) { if (d.length) carry.date = d[0]; if (pl) { carry.city = pl.city || carry.city; carry.uf = pl.uf || carry.uf; } continue; }
    const date = d[0] || carry.date || defaultDate || '', how = d[0] ? 'proprio' : carry.date ? 'herdada' : defaultDate ? 'padrao' : 'nenhuma';
    const useUf = pl ? pl.uf : carry.uf, useCity = pl ? (pl.city || (pl.uf === carry.uf ? carry.city : '')) : carry.city;
    const seen = new Set();
    for (const h of hits) {
      if (seen.has(h.sci)) continue; seen.add(h.sci);
      origin[how] += 1;
      rows.push({ data: date, especie: h.sci, nome_popular: h.common, grupo: h.group, municipio: useCity, uf: useUf, latitude: co[0]?.lat ?? '', longitude: co[0]?.lon ?? '', trecho_do_texto: b.length > 140 ? `${b.slice(0, 137)}…` : b });
      const s = seenSp.get(h.sci) || { sci: h.sci, common: h.common, group: h.group, count: 0 }; s.count += 1; seenSp.set(h.sci, s);
      if (useCity) { const k = `${useCity}|${useUf}`; cities.set(k, { name: useCity, uf: useUf, count: (cities.get(k)?.count || 0) + 1 }); }
    }
    if (d.length) carry.date = d[0]; if (pl) { carry.city = pl.city || carry.city; carry.uf = pl.uf || carry.uf; }
    co.forEach((c) => coords.push(c));
  }
  const species = [...seenSp.values()].sort((a, b) => b.count - a.count);
  const byGroup = species.reduce((a, s) => { const g = s.group || 'Sem grupo'; a[g] = (a[g] || 0) + 1; return a; }, {});
  const ds = [...dates].sort();
  if (origin.herdada) notes.push(`${origin.herdada} menção(ões) sem data própria herdaram a data do trecho anterior`);
  if (origin.nenhuma) notes.push(`${origin.nenhuma} menção(ões) ficaram sem data (informe uma data padrão para aproveitá-las)`);
  return { rows, species, byGroup, cities: [...cities.values()].sort((a, b) => b.count - a.count), dates: ds, coords: coords.length, origin, notes, blocks: bl.length };
}

const PLURAL = { Mamíferos: ['mamífero', 'mamíferos'], Répteis: ['réptil', 'répteis'], Aves: ['ave', 'aves'], Anfíbios: ['anfíbio', 'anfíbios'], Peixes: ['peixe', 'peixes'], Insetos: ['inseto', 'insetos'], Aracnídeos: ['aracnídeo', 'aracnídeos'] };
export function summaryText(m) {
  const n = m.species.length, pl = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  if (!n) return 'Li o texto, mas não encontrei nenhuma espécie conhecida.';
  const groups = Object.entries(m.byGroup).map(([g, k]) => { const p = PLURAL[g]; return p ? `${k} ${k === 1 ? p[0] : p[1]}` : `${k} ${g.toLowerCase()}`; }).join(', ');
  const parts = [`${pl(n, 'espécie', 'espécies')} (${groups})`, pl(m.rows.length, 'menção', 'menções')];
  if (m.cities.length) parts.push(pl(m.cities.length, 'cidade', 'cidades'));
  if (m.dates.length) parts.push(`${pl(m.dates.length, 'data', 'datas')}${m.dates.length > 1 ? ` (de ${m.dates[0]} a ${m.dates[m.dates.length - 1]})` : ` (${m.dates[0]})`}`);
  if (m.coords) parts.push(pl(m.coords, 'coordenada', 'coordenadas'));
  return `${parts.join(' · ')}.`;
}
