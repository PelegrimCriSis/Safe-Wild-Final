// Dashboard no estilo da referência: cartões de indicador, tendência em área, rosca e barras.
// Recebe um "modelo" já calculado a partir de dados reais; nada é inventado (exceto o exemplo, sempre rotulado).
import { esc } from './util.js';

const nf = (n) => Number(n).toLocaleString('pt-BR');
const fp = (p) => `${p >= 10 ? Math.round(p) : p.toFixed(1).replace('.', ',')}%`;
const RGB = { green: '46,229,157', blue: '58,160,255', amber: '255,176,32', red: '255,59,92', cyan: '34,211,238', orange: '255,122,47' };
const HEX = { green: '#2EE59D', blue: '#3AA0FF', amber: '#FFB020', red: '#FF3B5C', cyan: '#22D3EE', orange: '#FF7A2F' };
const RING = ['#2EE59D', '#3AA0FF', '#FFB020', '#FF3B5C', '#8B7BFF', '#5B6B8F'];
const ICON = {
  doc: '<path d="M7 3h7l4 4v14H7zM14 3v5h4M10 13h5M10 17h5"/>',
  paw: '<circle cx="7" cy="10" r="2"/><circle cx="12" cy="6.5" r="2"/><circle cx="17" cy="10" r="2"/><path d="M12 12c-3 0-5 3-4.5 5s2 2.5 4.5 1.5c2.5 1 4 .5 4.5-1.5S15 12 12 12z"/>',
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  alert: '<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.500 12l2.5 2.5 5-5"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  tree: '<path d="M12 21v-6M12 15c-4 0-6-2.5-6-5 0-2 1.5-3.500 3-3.500C9.500 4.5 10.800 3 12 3s2.5 1.5 3 3.500c1.5 0 3 1.5 3 3.500 0 2.5-2 5-6 5z"/>',
};
const charts = new Map();
const kill = (root) => { (charts.get(root) || []).forEach((c) => c.destroy()); charts.set(root, []); };

// ---------- modelos ----------
const tone = (up, goodWhenUp = false) => ((up > 0) === goodWhenUp ? 'good' : 'bad');
function diffText(cur, prev, unit) {
  if (prev == null) return { text: 'sem período anterior para comparar', cls: 'flat' };
  const d = cur - prev; if (!d) return { text: `igual ao ${unit} anterior`, cls: 'flat' };
  return { text: `${d > 0 ? '+' : ''}${nf(d)} ${d > 0 ? '↑' : '↓'} (vs ${unit} anterior)`, cls: tone(d) };
}
export function modelFromRecords(data, s, { city = '', source = '', updatedAt = '' } = {}) {
  const unit = s.period.unit || 'ano', series = s.period.series.slice(-12), recs = data.records;
  const keyOf = (r) => (unit === 'mês' ? r.date.slice(0, 7) : r.date.slice(0, 4));
  const sp = new Map(); recs.forEach((r) => { const k = keyOf(r); if (!sp.has(k)) sp.set(k, new Set()); sp.get(k).add(r.speciesId); });
  const cur = series.at(-1), prev = series.length > 1 ? series.at(-2) : null;
  const total = s.total, hi = recs.filter((r) => r.confidence === 'alta').length, topM = s.byMunicipality[0];
  const avg = total / Math.max(1, s.period.series.length);
  const groups = new Map(); const spById = new Map(data.species.map((x) => [x.id, x]));
  recs.forEach((r) => { const g = spById.get(r.speciesId)?.taxonomicGroup; if (g) groups.set(g, (groups.get(g) || 0) + 1); });
  const spl = s.bySpecies.slice(0, 4).map((x) => ({ ...x })); const rest = total - spl.reduce((a, x) => a + x.count, 0); if (rest > 0) spl.push({ label: 'Outras', count: rest });
  const donut = groups.size > 1 ? { title: 'Ocorrências por grupo', items: [...groups].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 5) } : { title: 'Ocorrências por espécie', items: spl };
  const bars = s.byMunicipality.length > 1 ? { title: 'Ocorrências por cidade', items: s.byMunicipality.slice(0, 4) } : { title: 'Ocorrências por espécie', items: s.bySpecies.slice(0, 4) };
  const d1 = diffText(cur.count, prev?.count, unit), dAvg = cur.count - avg;
  return {
    title: 'Painel de ocorrências', period: city ? `Recorte: ${city}` : 'Todas as cidades', source: `${source || 'fonte não informada'}${updatedAt ? ` · base de ${updatedAt.split('-').reverse().join('/')}` : ''}`,
    kpis: [
      { label: 'Ocorrências registradas', value: nf(total), d: d1, tone: 'green', icon: 'doc' },
      { label: 'Espécies envolvidas', value: nf(s.speciesCount), d: { text: `mais frequente: ${s.top.label}`, cls: 'flat' }, tone: 'blue', icon: 'paw' },
      { label: 'Cidades com registro', value: nf(s.municipalityCount), d: { text: topM ? `líder: ${topM.label} (${nf(topM.count)})` : '', cls: 'flat' }, tone: 'amber', icon: 'pin' },
      { label: 'Concentração na 1ª cidade', value: topM ? fp((topM.count / total) * 100) : '—', d: { text: topM ? topM.label : '', cls: 'flat' }, tone: 'red', icon: 'alert' },
      { label: 'Registros com confiança alta', value: fp((hi / total) * 100), d: { text: `${nf(hi)} de ${nf(total)}`, cls: 'flat' }, tone: 'green', icon: 'shield' },
      { label: `Média por ${unit}`, value: avg.toFixed(1).replace('.', ','), d: { text: `último ${unit}: ${nf(cur.count)} (${dAvg > 0 ? '+' : ''}${dAvg.toFixed(1).replace('.', ',')} vs média)`, cls: dAvg > 0 ? 'bad' : 'good' }, tone: 'cyan', icon: 'cal' },
    ],
    trend: { title: `Ocorrências e espécies por ${unit}`, sub: unit === 'mês' ? 'últimos 12 meses com dados' : 'por ano', labels: series.map((x) => x.label), series: [{ name: 'Ocorrências', values: series.map((x) => x.count), tone: 'green' }, { name: 'Espécies distintas', values: series.map((x) => sp.get(x.key)?.size || 0), tone: 'blue' }] },
    donut, bars, foot: `n = ${nf(total)} · Mais registros indicam onde houve notificação, não necessariamente onde há mais animais.`,
  };
}
export function modelFromRegion(res) {
  const g = res.gbif, a = res.areas[0], r = res.risk, lvTone = { Baixo: 'green', Moderado: 'amber', Alto: 'orange', 'Muito alto': 'red' }[r.level];
  const yrs = g.years.slice(-15);
  return {
    title: 'Fauna na região verificada', period: `${res.place.short} · raio de ${res.radiusKm} km`, source: 'GBIF (ocorrências) e OpenStreetMap (áreas naturais)',
    kpis: [
      { label: 'Nível de atenção', value: r.level, d: { text: `índice ${r.score} de 100`, cls: 'flat' }, tone: lvTone, icon: 'shield' },
      { label: 'Ocorrências de fauna', value: nf(g.total), d: { text: 'registros no GBIF no raio', cls: 'flat' }, tone: 'blue', icon: 'doc' },
      { label: 'Mamíferos registrados', value: nf(g.mammals.length) + (g.mammalsCut ? '+' : ''), d: { text: g.mammals[0] ? `mais registrado: ${g.mammals[0].common || g.mammals[0].name}` : 'nenhum identificado', cls: 'flat' }, tone: 'green', icon: 'paw' },
      { label: 'Répteis registrados', value: nf(g.reptiles.length), d: { text: g.reptiles[0] ? `mais registrado: ${g.reptiles[0].common || g.reptiles[0].name}` : 'nenhum identificado', cls: 'flat' }, tone: 'amber', icon: 'paw' },
      { label: 'Mata mais próxima', value: a ? (a.distM < 1000 ? `${a.distM} m` : `${(a.distM / 1000).toFixed(1).replace('.', ',')} km`) : '—', d: { text: a ? a.name : 'nenhuma área natural no raio', cls: 'flat' }, tone: 'cyan', icon: 'tree' },
      { label: 'Alertas importados perto', value: nf(res.recs.near.length), d: { text: res.hasData ? `${nf(res.recs.cross.length)} espécie(s) de outras regiões também ocorrem aqui` : 'nenhum banco importado', cls: res.recs.near.length ? 'bad' : 'flat' }, tone: 'red', icon: 'alert' },
    ],
    trend: yrs.length > 1 ? { title: 'Ocorrências de fauna por ano', sub: 'GBIF, últimos 15 anos com registro', labels: yrs.map((y) => y.label), series: [{ name: 'Ocorrências', values: yrs.map((y) => y.count), tone: 'green' }] } : null,
    donut: { title: 'Ocorrências por grupo', items: g.classes.slice(0, 5) }, bars: { title: 'Mamíferos mais registrados', items: g.mammals.slice(0, 4).map((m) => ({ label: m.common || m.name, count: m.count })) },
    rank: { title: 'Animais mais registrados no raio', items: [...g.mammals.slice(0, 6).map((m) => ({ name: m.common || m.name, sci: m.common ? m.name : '', count: m.count, tag: 'mamífero' })), ...g.reptiles.slice(0, 3).map((m) => ({ name: m.common || m.name, sci: m.common ? m.name : '', count: m.count, tag: 'réptil' }))].sort((a, b) => b.count - a.count) },
    foot: 'Ocorrências do GBIF refletem onde houve coleta e observação; não são atropelamentos nem medem a quantidade de animais.',
  };
}
// Painel da fauna de um município (GBIF): mesmo estilo do Painel. Nome popular em destaque e o científico embaixo.
export function modelFromCity(c, v, { cities = [], caption = '' } = {}) {
  const top = v.top[0], g0 = v.groups[0], gT = v.groups.reduce((a, x) => a + x.count, 0) || 1;
  const yrs = c.years.slice(-25), pk = c.years.reduce((a, y) => (y.count > a.count ? y : a), { count: -1 });
  const mpk = c.months.reduce((a, y) => (y.count > a.count ? y : a), { count: -1 }), mT = c.months.reduce((a, x) => a + x.count, 0);
  const nm = (s) => s.common || s.label;
  return {
    title: `Fauna em ${c.name} (GBIF)`, period: `${nf(c.count)} ocorrências`, source: `GBIF · ${c.how}`,
    kpis: [
      { label: 'Ocorrências de fauna', value: nf(c.count), d: { text: 'registros no GBIF dentro do município', cls: 'flat' }, tone: 'blue', icon: 'doc' },
      { label: 'Espécies registradas', value: nf(c.species.length) + (c.speciesCut ? '+' : ''), d: { text: 'identificadas até espécie', cls: 'flat' }, tone: 'green', icon: 'paw' },
      { label: 'Animal mais registrado', value: top ? nm(top) : '—', d: { text: top ? `${top.common ? `${top.label} · ` : ''}${nf(top.count)} registros` : '', cls: 'flat' }, tone: 'amber', icon: 'paw' },
      { label: 'Grupo mais registrado', value: g0 ? g0.label : '—', d: { text: g0 ? `${fp((g0.count / gT) * 100)} das ocorrências` : '', cls: 'flat' }, tone: 'cyan', icon: 'tree' },
      { label: 'Período com registros', value: v.firstYear ? (v.firstYear === v.lastYear ? String(v.firstYear) : `${v.firstYear}–${v.lastYear}`) : '—', d: { text: pk.count >= 0 ? `pico em ${pk.label} (${nf(pk.count)})` : '', cls: 'flat' }, tone: 'orange', icon: 'cal' },
      { label: 'Época com mais registros', value: mpk.count > 0 ? mpk.label.toUpperCase() : '—', d: { text: mpk.count > 0 ? `${nf(mpk.count)} de ${nf(mT)} com mês informado` : '', cls: 'flat' }, tone: 'red', icon: 'cal' },
    ],
    trend: yrs.length > 1 ? { title: 'Ocorrências de fauna por ano', sub: 'GBIF, últimos 25 anos com registro', labels: yrs.map((y) => y.label), series: [{ name: 'Ocorrências', values: yrs.map((y) => y.count), tone: 'green' }] } : null,
    donut: { title: 'Ocorrências por grupo', items: v.groups.slice(0, 5) },
    bars: cities.length > 1 ? { title: 'Ocorrências por cidade', items: cities.map((x) => ({ label: x.name, count: x.count })) } : { title: 'Ocorrências por época do ano', items: c.months.map((x) => ({ label: x.label, count: x.count })) },
    rank: { title: 'Animais mais registrados', total: v.species.reduce((a, x) => a + x.count, 0), items: v.top.slice(0, 10).map((s) => ({ name: nm(s), sci: s.common ? s.label : '', count: s.count })) },
    months: cities.length > 1 && c.months.some((x) => x.count) ? { title: 'Em que época do ano', items: c.months } : null,
    foot: caption || 'Ocorrências do GBIF refletem onde houve coleta e observação; não são atropelamentos.',
  };
}
export function sampleModel() {
  const L = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'], a = [4, 7, 9, 6, 8, 14, 11, 7, 13, 15, 10, 12], b = [3, 4, 5, 4, 5, 7, 6, 5, 7, 8, 6, 7];
  return {
    sample: true, title: 'Painel de ocorrências', period: 'Exemplo ilustrativo', source: 'dados fictícios, só para mostrar o layout',
    kpis: [
      { label: 'Ocorrências registradas', value: '116', d: { text: '+2 ↑ (vs mês anterior)', cls: 'bad' }, tone: 'green', icon: 'doc' },
      { label: 'Espécies envolvidas', value: '9', d: { text: 'mais frequente: Quati', cls: 'flat' }, tone: 'blue', icon: 'paw' },
      { label: 'Cidades com registro', value: '4', d: { text: 'líder: Naviraí (52)', cls: 'flat' }, tone: 'amber', icon: 'pin' },
      { label: 'Concentração na 1ª cidade', value: '45%', d: { text: 'Naviraí', cls: 'flat' }, tone: 'red', icon: 'alert' },
      { label: 'Registros com confiança alta', value: '62%', d: { text: '72 de 116', cls: 'flat' }, tone: 'green', icon: 'shield' },
      { label: 'Média por mês', value: '9,7', d: { text: 'último mês: 12 (+2,3 vs média)', cls: 'bad' }, tone: 'cyan', icon: 'cal' },
    ],
    trend: { title: 'Ocorrências e espécies por mês', sub: 'exemplo', labels: L, series: [{ name: 'Ocorrências', values: a, tone: 'green' }, { name: 'Espécies distintas', values: b, tone: 'blue' }] },
    donut: { title: 'Ocorrências por espécie', items: [{ label: 'Quati', count: 41 }, { label: 'Capivara', count: 29 }, { label: 'Tamanduá-bandeira', count: 22 }, { label: 'Raposa', count: 14 }, { label: 'Outras', count: 10 }] },
    bars: { title: 'Ocorrências por cidade', items: [{ label: 'Naviraí', count: 52 }, { label: 'Nova Andradina', count: 31 }, { label: 'Batayporã', count: 21 }, { label: 'Ivinhema', count: 12 }] },
    foot: 'Estes números são fictícios e não vêm de nenhuma fonte.',
  };
}

// ---------- desenho ----------
const kcard = (k) => `<article class="kcard" style="--rgb:${RGB[k.tone]};--hex:${HEX[k.tone]}"><div class="kcard__t"><h3>${esc(k.label)}</h3><p class="kcard__v"${String(k.value).length > 9 ? ' style="font-size:clamp(1.35rem,1.1rem + 1vw,1.9rem)"' : ''}>${esc(k.value)}</p><p class="kcard__d is-${k.d.cls}">${esc(k.d.text)}</p></div><svg class="kcard__i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k.icon]}</svg></article>`;
const TICK = '#9FB0D6', GRID = 'rgba(159,176,214,.14)';
const grad = (ctx, rgb, h, a = 0.42) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},.02)`); return g; };
const tip = { backgroundColor: '#070E22', borderColor: 'rgba(159,176,214,.3)', borderWidth: 1, padding: 10, titleColor: '#fff', bodyColor: '#DCE6FF' };

export function renderDashboard(root, m, { tabs = [], onTab = () => {}, onImport = () => {}, onSample = () => {}, onClearSample = () => {}, hideImport = false } = {}) {
  kill(root);
  const bar = (right = '') => `<div class="dash-bar"><strong>${esc(m?.title || 'Painel de ocorrências')}</strong><span>${esc(m?.period || '')}</span><span class="dash-bar__src">${esc(m?.source || '')}</span><div class="dash-bar__act">${right}</div></div>`;
  const tabHtml = tabs.length > 1 ? `<div class="dash-tabs" role="tablist">${tabs.map((t) => `<button type="button" role="tab" class="dash-tab" aria-selected="${t.active}" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>` : '';
  if (!m) {
    root.innerHTML = `${bar()}<div class="dash-empty"><h3>O painel começa quando houver dados</h3><p>Importe o banco do projeto (arquivo, API ou JSON colado). O site descobre sozinho quais campos são data, espécie, cidade e coordenadas. Ou verifique um endereço acima para ver a fauna da região.</p><div class="dash-empty__act"><button class="btn btn--primary" type="button" data-open-import>Importar dados</button><button class="btn btn--ghost" type="button" data-sample>Ver exemplo fictício</button></div></div>`;
    root.querySelector('[data-sample]').addEventListener('click', onSample); return;
  }
  root.innerHTML = `${tabHtml}${m.sample ? '<p class="dash-warn" role="status">Exemplo fictício: estes números não vêm de nenhuma fonte. <button type="button" class="linkbtn" data-clear-sample>Sair do exemplo</button></p>' : ''}
  ${bar(hideImport ? '' : '<button class="iconbtn" type="button" data-open-import aria-label="Importar dados" title="Importar dados"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button>')}
  <div class="kgrid">${m.kpis.map(kcard).join('')}</div>
  ${m.trend ? `<section class="panel"><h3>${esc(m.trend.title)}</h3><p class="panel__sub">${esc(m.trend.sub)}</p><div class="plot plot--trend"><canvas role="img" aria-label="${esc(m.trend.title)}"></canvas></div></section>` : ''}
  <div class="pair"><section class="panel"><h3>${esc(m.donut.title)}</h3><div class="donut"><div class="plot plot--donut"><canvas role="img" aria-label="${esc(m.donut.title)}"></canvas></div><ul class="dlegend">${legend(m.donut.items)}</ul></div></section>
  <section class="panel"><h3>${esc(m.bars.title)}</h3><div class="plot plot--bars"><canvas role="img" aria-label="${esc(m.bars.title)}"></canvas></div></section></div>
  ${m.rank || m.months ? `<div class="pair">${m.rank ? rankPanel(m.rank) : ''}${m.months ? `<section class="panel"><h3>${esc(m.months.title)}</h3><div class="plot plot--months"><canvas role="img" aria-label="${esc(m.months.title)}"></canvas></div></section>` : ''}</div>` : ''}
  <p class="dash-foot">${esc(m.foot)}</p>
  <details class="dash-table"><summary>Ver tabela de dados</summary><table><thead><tr><th>${esc(m.donut.title)}</th><th>Qtd.</th></tr></thead><tbody>${m.donut.items.map((i) => `<tr><td>${esc(i.label)}</td><td>${nf(i.count)}</td></tr>`).join('')}</tbody></table>${m.rank ? `<table><thead><tr><th>${esc(m.rank.title)}</th><th>Nome científico</th><th>Qtd.</th></tr></thead><tbody>${m.rank.items.map((i) => `<tr><td>${esc(i.name)}</td><td><i>${esc(i.sci)}</i></td><td>${nf(i.count)}</td></tr>`).join('')}</tbody></table>` : ''}</details>`;
  root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => onTab(b.dataset.tab)));
  root.querySelector('[data-clear-sample]')?.addEventListener('click', onClearSample);
  if (!window.Chart) { root.insertAdjacentHTML('beforeend', '<p class="dash-warn">A biblioteca de gráficos (Chart.js) não carregou.</p>'); return; }
  const cs = charts.get(root), C = window.Chart, cv = (sel) => root.querySelector(`${sel} canvas`);
  Object.assign(C.defaults, { font: { family: 'Inter, system-ui, sans-serif', size: 12 }, color: TICK });
  if (m.trend) cs.push(new C(cv('.plot--trend'), { type: 'line', data: { labels: m.trend.labels, datasets: m.trend.series.map((s) => ({ label: s.name, data: s.values, borderColor: HEX[s.tone], backgroundColor: (c) => grad(c.chart.ctx, RGB[s.tone], c.chart.height), fill: true, tension: 0.42, pointRadius: 0, pointHoverRadius: 5, borderWidth: 2.5 })) },
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { color: GRID }, ticks: { color: TICK, maxRotation: 0, autoSkipPadding: 12 } }, y: { beginAtZero: true, grid: { color: GRID }, ticks: { color: TICK, precision: 0 }, border: { display: false } } }, plugins: { legend: { position: 'bottom', labels: { color: '#DCE6FF', usePointStyle: true, boxWidth: 8, padding: 18 } }, tooltip: tip } } }));
  const tot = m.donut.items.reduce((a, i) => a + i.count, 0);
  cs.push(new C(cv('.plot--donut'), { type: 'doughnut', data: { labels: m.donut.items.map((i) => i.label), datasets: [{ data: m.donut.items.map((i) => i.count), backgroundColor: RING, borderWidth: 0, spacing: 3, borderRadius: 4 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '66%', plugins: { legend: { display: false }, tooltip: { ...tip, callbacks: { label: (c) => `${nf(c.parsed)} (${fp((c.parsed / tot) * 100)})` } } } },
    plugins: [{ id: 'mid', afterDraw(ch) { const { ctx, chartArea: a } = ch, x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2; ctx.save(); ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '700 26px Sora, sans-serif'; ctx.fillText(nf(tot), x, y + 6); ctx.fillStyle = TICK; ctx.font = '12px Inter, sans-serif'; ctx.fillText('total', x, y + 24); ctx.restore(); } }] }));
  cs.push(new C(cv('.plot--bars'), { type: 'bar', data: { labels: m.bars.items.map((i) => i.label), datasets: [{ data: m.bars.items.map((i) => i.count), borderRadius: 8, maxBarThickness: 64, backgroundColor: (c) => { const k = c.dataIndex % 4, rgb = [RGB.green, RGB.blue, RGB.cyan, RGB.amber][k], g = c.chart.ctx.createLinearGradient(0, 0, 0, c.chart.height); g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(1, `rgba(${rgb},.35)`); return g; } }] },
    options: { responsive: true, maintainAspectRatio: false, layout: { padding: { top: 24 } }, scales: { x: { grid: { display: false }, ticks: { color: '#DCE6FF', maxRotation: 0 } }, y: { display: false, beginAtZero: true } }, plugins: { legend: { display: false }, tooltip: tip } },
    plugins: [{ id: 'val', afterDatasetsDraw(ch) { const { ctx } = ch; ctx.save(); ctx.fillStyle = '#fff'; ctx.font = '700 13px Sora, sans-serif'; ctx.textAlign = 'center'; ch.getDatasetMeta(0).data.forEach((b, i) => ctx.fillText(nf(ch.data.datasets[0].data[i]), b.x, b.y - 8)); ctx.restore(); } }] }));
  if (m.months) {
    const mx = Math.max(...m.months.items.map((i) => i.count)), mT = m.months.items.reduce((a, i) => a + i.count, 0);
    cs.push(new C(cv('.plot--months'), { type: 'bar', data: { labels: m.months.items.map((i) => i.label), datasets: [{ data: m.months.items.map((i) => i.count), borderRadius: 6, maxBarThickness: 34, backgroundColor: m.months.items.map((i) => (i.count === mx ? '#FFB020' : 'rgba(46,229,157,.75)')) }] },
      options: { responsive: true, maintainAspectRatio: false, scales: { x: { grid: { display: false }, ticks: { color: '#DCE6FF' } }, y: { beginAtZero: true, grid: { color: GRID }, ticks: { color: TICK, precision: 0 }, border: { display: false } } }, plugins: { legend: { display: false }, tooltip: { ...tip, callbacks: { label: (c) => `${nf(c.parsed.y)} (${fp((c.parsed.y / (mT || 1)) * 100)})` } } } } }));
  }
}
function rankPanel(r) {
  const max = Math.max(1, ...r.items.map((i) => i.count)), tot = r.total || r.items.reduce((a, i) => a + i.count, 0) || 1;
  return `<section class="panel"><h3>${esc(r.title)}</h3><ol class="rank">${r.items.map((i, n) => `<li style="--w:${((i.count / max) * 100).toFixed(1)}%;--c:${RING[n % RING.length]}"><span class="rank__n"><b>${esc(i.name)}</b>${i.sci ? `<i>${esc(i.sci)}</i>` : ''}</span><span class="rank__t"><u></u></span><em>${nf(i.count)} <small>${fp((i.count / tot) * 100)}</small></em></li>`).join('') || '<li class="muted">nenhum identificado</li>'}</ol></section>`;
}
function legend(items) { const t = items.reduce((a, i) => a + i.count, 0); return items.map((i, n) => `<li><i style="background:${RING[n % RING.length]}"></i><span>${esc(i.label)}</span><b>${fp((i.count / t) * 100)}</b></li>`).join(''); }
