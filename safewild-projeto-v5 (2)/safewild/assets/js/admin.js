// Admin: edita uma cópia dos dados (rascunho no navegador) e pode publicar no GitHub.
import { loadRaw, readDraft, DRAFT_KEY } from './data.js';
import { esc } from './util.js';

const $ = (id) => document.getElementById(id);
const FILES = ['meta', 'species', 'records', 'municipalities', 'sources', 'places'];
const CFG = 'safewild:admin-cfg', TOKEN = 'safewild:admin-token';
let work = null, undo = [];

function flash(t, err = false) { const m = $('adm-msg'); m.textContent = t; m.className = err ? 'imp-msg is-error' : 'imp-msg'; }
function persist() { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(work)); } catch { flash('Não foi possível salvar o rascunho neste navegador.', true); } }
function mutate(fn, msg) { undo.push(JSON.stringify(work)); if (undo.length > 20) undo.shift(); fn(work); persist(); render(); flash(msg); }
const count = (key, id) => work.records.filter((r) => r[key] === id).length;
const table = (head, rows, empty) => (rows.length ? `<div class="imp-scroll"><table class="adm-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<p class="note">${empty}</p>`);
const del = (act, id, label = 'Remover') => `<button class="btn btn--ghost adm-del" type="button" data-act="${act}" data-id="${esc(id)}">${label}</button>`;

function render() {
  const w = work, sp = new Map(w.species.map((s) => [s.id, s.commonName])), mu = new Map(w.municipalities.map((m) => [m.id, m.name])), so = new Map(w.sources.map((s) => [s.id, s.name]));
  $('adm-summary').innerHTML = `<dl class="adm-kpis">${[['Locais', (w.places || []).length], ['Fontes', w.sources.length], ['Espécies', w.species.length], ['Municípios', w.municipalities.length], ['Registros', w.records.length], ['Rascunho', readDraft() ? 'com alterações locais' : 'igual ao publicado']].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  $('adm-sources').innerHTML = table(['Nome', 'Tipo', 'Situação', 'Acessada em', 'Registros', ''], w.sources.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.type || '')}</td><td><select data-set="status" data-id="${esc(s.id)}"><option value="prevista"${s.status !== 'em_uso' ? ' selected' : ''}>Prevista</option><option value="em_uso"${s.status === 'em_uso' ? ' selected' : ''}>Em uso</option></select></td><td><input type="date" data-set="accessedAt" data-id="${esc(s.id)}" value="${esc(s.accessedAt || '')}"></td><td>${count('sourceId', s.id)}</td><td>${del('rm-source', s.id, 'Remover fonte')}</td></tr>`), 'Nenhuma fonte cadastrada.');
  $('adm-species').innerHTML = table(['Nome popular', 'Científico', 'Grupo', 'Registros', ''], w.species.map((s) => `<tr><td>${esc(s.commonName)}</td><td class="sci">${esc(s.scientificName || '')}</td><td>${esc(s.taxonomicGroup || '')}</td><td>${count('speciesId', s.id)}</td><td>${del('rm-species', s.id)}</td></tr>`), 'Nenhuma espécie cadastrada.');
  $('adm-municipalities').innerHTML = table(['Nome', 'UF', 'Registros', ''], w.municipalities.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.uf || '')}</td><td>${count('municipalityId', m.id)}</td><td>${del('rm-muni', m.id)}</td></tr>`), 'Nenhum município cadastrado.');
  const sel = $('adm-rec-src'), cur = sel.value;
  sel.innerHTML = `<option value="">Todas</option>${w.sources.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}`; sel.value = w.sources.some((s) => s.id === cur) ? cur : '';
  const list = w.records.filter((r) => !sel.value || r.sourceId === sel.value);
  $('adm-records').innerHTML = table(['Data', 'Espécie', 'Município', 'Fonte', 'Confiab.', ''], list.slice(0, 200).map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(sp.get(r.speciesId) || r.speciesId)}</td><td>${esc(mu.get(r.municipalityId) || r.municipalityId)}</td><td>${esc(so.get(r.sourceId) || r.sourceId)}</td><td>${esc(r.confidence || '')}</td><td>${del('rm-record', r.id)}</td></tr>`), 'Nenhum registro.') + (list.length > 200 ? `<p class="note">Mostrando 200 de ${list.length}. Remova por fonte, espécie ou município para ações em lote.</p>` : '');
  $('adm-places').innerHTML = table(['Local', 'Tipo', 'Cidade', 'Via próxima', 'Fauna', 'Flora', ''], (w.places || []).map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.type || '')}</td><td>${esc(p.city || '')}</td><td>${p.nearestRoadM == null ? '—' : `${p.nearestRoadM} m`}</td><td>${p.fauna?.total ?? 0}</td><td>${p.flora?.total ?? 0}</td><td>${del('rm-place', p.id)}</td></tr>`), 'Nenhum local registrado.');
  const m = w.meta, c = m.credits || {};
  $('am-updated').value = m.updatedAt || ''; $('am-status').value = m.status || 'empty'; $('am-authors').value = (c.authors || []).join(', ');
  $('am-course').value = c.course || ''; $('am-inst').value = c.institution || ''; $('am-advisor').value = c.advisor || '';
}

const KINDS = { 'rm-source': { label: 'fonte', key: 'sourceId', list: 'sources' }, 'rm-species': { label: 'espécie', key: 'speciesId', list: 'species' }, 'rm-muni': { label: 'município', key: 'municipalityId', list: 'municipalities' } };
function removeEntity(act, id) {
  const k = KINDS[act], ent = work[k.list].find((x) => x.id === id), n = count(k.key, id);
  if (!confirm(`Remover ${k.label} "${ent?.name || ent?.commonName || id}" e ${n} registro(s) ligado(s) a ela? Você poderá desfazer.`)) return;
  mutate((w) => { w.records = w.records.filter((r) => r[k.key] !== id); w[k.list] = w[k.list].filter((x) => x.id !== id); }, `Removido, junto com ${n} registro(s).`);
}
const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const body = (name) => `${JSON.stringify(work[name], null, 2)}\n`;

async function publish() {
  const cfg = { owner: $('ap-owner').value.trim(), repo: $('ap-repo').value.trim(), branch: $('ap-branch').value.trim() || 'main', prefix: $('ap-prefix').value.trim() };
  const token = $('ap-token').value.trim();
  if (!cfg.owner || !cfg.repo || !token) return flash('Preencha dono, repositório e token para publicar.', true);
  if (!/^[\w.-]+$/.test(cfg.owner) || !/^[\w.-]+$/.test(cfg.repo)) return flash('Dono ou repositório com caracteres inválidos.', true);
  try { localStorage.setItem(CFG, JSON.stringify(cfg)); if ($('ap-remember').checked) localStorage.setItem(TOKEN, token); else localStorage.removeItem(TOKEN); } catch { /* ignorar */ }
  const hdr = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
  try {
    for (const name of FILES) {
      flash(`Publicando ${name}.json…`);
      const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.prefix.replace(/^\/+/, '')}${name}.json`;
      const cur = await fetch(`${url}?ref=${encodeURIComponent(cfg.branch)}`, { headers: hdr });
      if (cur.status === 401 || cur.status === 403) throw new Error('Token inválido ou sem permissão de escrita em Contents.');
      if (cur.status !== 404 && !cur.ok) throw new Error(`GitHub respondeu HTTP ${cur.status} ao ler ${name}.json.`);
      const sha = cur.ok ? (await cur.json()).sha : undefined;
      const put = await fetch(url, { method: 'PUT', headers: hdr, body: JSON.stringify({ message: `SafeWild admin: atualiza ${name}.json`, content: b64(body(name)), branch: cfg.branch, ...(sha ? { sha } : {}) }) });
      if (!put.ok) throw new Error(`Falha ao gravar ${name}.json (HTTP ${put.status}). Verifique repositório, branch e permissões.`);
    }
    flash('Publicado! O site pode levar cerca de 1 minuto para atualizar. Depois, use "Descartar rascunho" para conferir a versão publicada.');
  } catch (e) { flash(e instanceof TypeError ? 'Não foi possível acessar o GitHub (sem internet ou acesso bloqueado).' : e.message, true); }
}
function download() {
  FILES.forEach((name, i) => setTimeout(() => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([body(name)], { type: 'application/json' })), download: `${name}.json` }); a.click(); URL.revokeObjectURL(a.href); }, i * 350));
  flash('Baixando os 5 arquivos. Substitua os da pasta data/ do projeto.');
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return; const id = b.dataset.id;
  switch (b.dataset.act) {
    case 'rm-source': case 'rm-species': case 'rm-muni': return removeEntity(b.dataset.act, id);
    case 'rm-place': return mutate((w) => { w.places = w.places.filter((p) => p.id !== id); }, 'Local removido.');
    case 'rm-record': return mutate((w) => { w.records = w.records.filter((r) => r.id !== id); }, 'Registro removido.');
    case 'undo': if (!undo.length) return flash('Nada para desfazer.'); work = JSON.parse(undo.pop()); persist(); render(); return flash('Última alteração desfeita.');
    case 'discard': if (!confirm('Descartar o rascunho e voltar à versão publicada dos arquivos?')) return; try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignorar */ } undo = []; return init();
    case 'publish': return publish();
    case 'download': return download();
  }
});
document.addEventListener('change', (e) => {
  const s = e.target.dataset.set; if (!s) return;
  mutate((w) => { const src = w.sources.find((x) => x.id === e.target.dataset.id); if (src) src[s] = e.target.value || null; }, 'Fonte atualizada.');
});
$('adm-rec-src').addEventListener('change', render);
$('adm-meta').addEventListener('submit', (e) => {
  e.preventDefault();
  mutate((w) => {
    w.meta = { ...w.meta, updatedAt: $('am-updated').value || null, status: $('am-status').value,
      credits: { authors: $('am-authors').value.split(',').map((x) => x.trim()).filter(Boolean), course: $('am-course').value.trim() || null, institution: $('am-inst').value.trim() || null, advisor: $('am-advisor').value.trim() || null } };
  }, 'Informações do projeto salvas.');
});

async function init() {
  try { work = readDraft() || await loadRaw('../data/'); work.places = Array.isArray(work.places) ? work.places : []; }
  catch (err) { return flash(`${err.message} Abra o site por um servidor local ou pelo GitHub Pages.`, true); }
  try { const c = JSON.parse(localStorage.getItem(CFG) || '{}'); $('ap-owner').value = c.owner || ''; $('ap-repo').value = c.repo || ''; $('ap-branch').value = c.branch || 'main'; $('ap-prefix').value = c.prefix || 'data/'; $('ap-token').value = localStorage.getItem(TOKEN) || ''; $('ap-remember').checked = !!localStorage.getItem(TOKEN); } catch { /* ignorar */ }
  render(); flash(readDraft() ? 'Rascunho local carregado.' : 'Dados publicados carregados.');
}
init();
