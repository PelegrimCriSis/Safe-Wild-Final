// Filtro por cidade: o visitante digita uma cidade e o site diz se há registros dela nos dados carregados.
import { esc } from '../util.js';
import { norm, suggestMs, isMsCity } from '../municipios.js';

const $ = (id) => document.getElementById(id);
let cities = [], selected = '', onPick = () => {};
export const selectedCity = () => selected;
export const cityName = (id) => cities.find((c) => c.id === id)?.name ?? '';

const say = (t) => { const m = $('city-msg'); if (m) m.textContent = t; };
const plural = (n) => `${n} registro${n === 1 ? '' : 's'}`;
function chips(list = cities.slice(0, 6)) {
  const box = $('city-chips'); if (!box) return;
  box.innerHTML = `<button type="button" class="chip" data-city="" aria-pressed="${!selected}">Todas as cidades</button>`
    + list.map((c) => `<button type="button" class="chip" data-city="${esc(c.id)}" aria-pressed="${selected === c.id}">${esc(c.name)} <small>(${c.count})</small></button>`).join('');
}
function pick(id) {
  selected = id; const c = cities.find((x) => x.id === id);
  $('city-q').value = c ? c.name : '';
  say(c ? `Mostrando ${plural(c.count)} de ${c.name}. Os gráficos e indicadores abaixo usam só esta cidade.` : '');
  onPick();
}
const find = (q) => {
  const k = norm(q); if (!k) return [];
  const exact = cities.find((c) => norm(c.name) === k); if (exact) return [exact];
  return cities.filter((c) => norm(c.name).split(' ').some((w) => w.startsWith(k)) || norm(c.name).includes(k));
};
function evaluate(q) {
  const hit = find(q);
  if (!norm(q)) return pick('');
  if (hit.length === 1) return pick(hit[0].id);
  if (hit.length > 1) { say(`Mais de uma cidade combina com "${q}". Escolha uma:`); return chips(hit); }
  const ms = suggestMs(q), known = ms.length ? ms[0] : null;
  const present = cities.slice(0, 8).map((c) => `${c.name} (${c.count})`).join(', ');
  say(`Nenhum registro de "${q}" nos dados carregados.${known && isMsCity(known) ? ` ${known} é município de Mato Grosso do Sul, mas não aparece nesta base.` : ''}${present ? ` Cidades presentes: ${present}.` : ''}`);
  chips();
}

// Recalcula a lista de cidades a partir de TODOS os registros (antes do filtro). Retorna a cidade selecionada ('' = todas).
export function syncCityFilter(records, municipalities) {
  const names = new Map(municipalities.map((m) => [m.id, m.name])), cnt = new Map();
  for (const r of records) cnt.set(r.municipalityId, (cnt.get(r.municipalityId) || 0) + 1);
  cities = [...cnt].map(([id, count]) => ({ id, name: names.get(id) || id, count })).filter((c) => c.name !== 'Não informado').sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
  if (selected && !cities.some((c) => c.id === selected)) selected = '';
  const box = $('city-filter'); if (!box) return selected;
  box.hidden = !cities.length;
  $('city-list').innerHTML = cities.map((c) => `<option value="${esc(c.name)}">${plural(c.count)}</option>`).join('');
  if (!selected) { chips(); const q = $('city-q'); if (document.activeElement !== q && !$('city-msg').textContent.startsWith('Nenhum')) q.value = ''; } else chips();
  return selected;
}

export function initCityFilter(cb) {
  onPick = cb; const q = $('city-q'); if (!q) return;
  q.addEventListener('input', () => { const h = find(q.value); if (h.length === 1 && norm(h[0].name) === norm(q.value)) pick(h[0].id); });
  q.addEventListener('change', () => evaluate(q.value));
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') evaluate(q.value); });
  $('city-clear').addEventListener('click', () => { say(''); pick(''); });
  $('city-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-city]'); if (b) pick(b.dataset.city); });
}
