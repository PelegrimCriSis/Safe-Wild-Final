import { initNav } from './ui/nav.js';
import { initReveal } from './ui/reveal.js';
import { initToTop } from './ui/totop.js';
import { loadAll, readDraft, DRAFT_KEY } from './data.js';
import { computeStats } from './stats.js';
import { initBiodiversity } from './biodiversity.js';
import { initPlaces, renderRegistered } from './places.js';
import { initImporter, withImport } from './importer.js';
import { initCatalog, showCatalog, catalogLoading, catalogError } from './catalog.js';
import { renderSources, renderFooter } from './ui/sources.js';
import { renderDashboard, modelFromRecords, modelFromRegion, sampleModel } from './dashboard.js';
import { initRisk } from './risk.js';
import { initCityFilter, syncCityFilter, cityName } from './ui/cityfilter.js';

document.documentElement.dataset.ready = '1';
initNav(); initReveal(); initToTop(); initCatalog();

const dash = document.getElementById('dash');
let base = { meta: {}, species: [], records: [], municipalities: [], sources: [], places: [], discarded: [], possibleDuplicates: [] };
let region = null, tab = 'dados', sample = false, last = null;
const fmtDate = (d) => (d ? d.split('-').reverse().join('/') : null);
const esc = (s) => String(s).replace(/[<>&]/g, '');

function fail(err) {
  console.error('[SafeWild]', err);
  document.getElementById('sources-list').innerHTML = `<div class="alert" role="alert"><strong>Não foi possível carregar as fontes</strong><span>${esc(err.message)}</span></div>`;
  catalogError(err.message, boot);
  dash.innerHTML = `<div class="alert" role="alert"><strong>Não foi possível carregar os dados</strong><span>${esc(err.message)}</span><button class="btn btn--ghost" type="button" id="dash-retry">Tentar novamente</button></div>`;
  document.getElementById('dash-retry').addEventListener('click', boot);
}

function render() {
  try {
    const all = withImport(base), cityId = syncCityFilter(all.records, all.municipalities), city = cityId ? cityName(cityId) : '';
    const data = cityId ? { ...all, records: all.records.filter((r) => r.municipalityId === cityId) } : all;
    const s = computeStats(data);
    document.getElementById('base-update').textContent = `Data de atualização da base: ${fmtDate(data.meta?.updatedAt) ?? 'ainda não definida'}.`;
    renderRegistered(data.places); renderSources(data.sources); renderFooter(data.meta); showCatalog(data, s);
    last = { all, data, s, city };
    const tabs = [];
    if (s.total) tabs.push({ id: 'dados', label: 'Ocorrências importadas', active: false });
    if (region) tabs.push({ id: 'regiao', label: `Fauna perto de ${region.place.short}`, active: false });
    const cur = sample ? null : tabs.find((t) => t.id === tab) || tabs[0];
    if (cur) cur.active = true;
    let model = null;
    if (sample) model = sampleModel();
    else if (cur?.id === 'regiao') model = modelFromRegion(region);
    else if (cur?.id === 'dados') {
      const top = [...data.records.reduce((m, r) => m.set(r.sourceId, (m.get(r.sourceId) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0]?.[0];
      model = modelFromRecords(data, s, { city, source: data.sources.find((x) => x.id === top)?.name, updatedAt: data.meta?.updatedAt });
    }
    renderDashboard(dash, model, { tabs: sample ? [] : tabs, onTab: (id) => { tab = id; render(); }, onSample: () => { sample = true; render(); }, onClearSample: () => { sample = false; render(); } });
    const st = document.getElementById('panorama-status');
    st.hidden = !(data.discarded.length || data.possibleDuplicates.length);
    st.textContent = `${data.discarded.length} registro(s) descartado(s) por inconsistência e ${data.possibleDuplicates.length} possível(is) duplicata(s); detalhes no console.`;
  } catch (err) { fail(err); }
}

async function boot() {
  catalogLoading();
  try { base = await loadAll(); } catch (err) { return fail(err); }
  render();
}
initBiodiversity();
if (readDraft()) document.getElementById('draft-banner').hidden = false;
document.getElementById('draft-discard').addEventListener('click', () => { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignorar */ } location.reload(); });
initPlaces(async () => { try { base = await loadAll(); } catch { /* mantém a base anterior */ } render(); });
initImporter(() => { sample = false; tab = 'dados'; render(); });
initCityFilter(render);
initRisk({
  getData: () => withImport(base),
  onResult: (res) => { region = res; tab = 'regiao'; sample = false; render(); },
});
boot();
