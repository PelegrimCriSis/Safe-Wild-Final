// Mapa da verificação de risco: satélite + rodovias, matas e alertas desenhados por cima (Leaflet, sob demanda).
// Camadas de fundo: Esri World Imagery (as datas das imagens variam por local) e Sentinel-2 sem nuvens (EOX).
// Nenhuma fonte gratuita é "a mais recente do mundo": para conferir desmatamento recente, use os links de Google Maps,
// Google Earth e Global Forest Watch que aparecem junto do mapa.
import { esc } from './util.js';

export const BASEMAPS = [
  { id: 'esri', name: 'Satélite', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attr: 'Imagens: Esri, Maxar, Earthstar Geographics e comunidade GIS', maxZoom: 19 },
  { id: 's2', name: 'Sentinel-2 (2024)', url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg', attr: 'Sentinel-2 cloudless 2024 por EOX (CC BY-NC-SA 4.0), dados Copernicus Sentinel modificados', maxZoom: 18, maxNativeZoom: 14 },
  { id: 'osm', name: 'Mapa de ruas', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© colaboradores do OpenStreetMap', maxZoom: 19 },
];
let leaflet = null, current = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leaflet) return leaflet;
  leaflet = new Promise((ok, fail) => {
    const base = new URL('../vendor/', import.meta.url).href;
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${base}leaflet.css` }));
    const s = Object.assign(document.createElement('script'), { src: `${base}leaflet.js` });
    s.onload = () => ok(window.L); s.onerror = () => { leaflet = null; fail(new Error('Não consegui carregar o mapa (assets/vendor/leaflet.js).')); };
    document.head.append(s);
  });
  return leaflet;
}
export function mapLinks(lat, lon) {
  const gfw = btoa(JSON.stringify({ center: { lat: +lat.toFixed(4), lng: +lon.toFixed(4) }, zoom: 13 }));
  return [
    ['Google Maps (satélite)', `https://www.google.com/maps/@${lat.toFixed(5)},${lon.toFixed(5)},16z/data=!3m1!1e3`],
    ['Google Earth', `https://earth.google.com/web/@${lat.toFixed(5)},${lon.toFixed(5)},300a,3000d,35y,0h,0t,0r`],
    ['Desmatamento (Global Forest Watch)', `https://www.globalforestwatch.org/map/?map=${encodeURIComponent(gfw)}`],
    ['Alertas de desmatamento (MapBiomas)', 'https://plataforma.alerta.mapbiomas.org/'],
  ];
}
export const mapHtml = (res) => `<section class="risk__map"><h4>Mapa e satélite</h4>
  <div class="rmap__bar" role="group" aria-label="Camadas do mapa"><span class="rmap__lbl">Fundo</span>${BASEMAPS.map((b, i) => `<button type="button" class="chip" data-base="${b.id}" aria-pressed="${i === 0}">${esc(b.name)}</button>`).join('')}
    <span class="rmap__lbl">Por cima</span><label class="imp-check"><input type="checkbox" data-ov="areas" checked> Matas (verde)</label><label class="imp-check"><input type="checkbox" data-ov="danger" checked> Zonas de perigo (vermelho)</label><label class="imp-check"><input type="checkbox" data-ov="roads" checked> Rodovias</label><label class="imp-check"><input type="checkbox" data-ov="alerts" checked> Alertas do banco</label></div>
  <div id="risk-map" class="rmap" role="region" aria-label="Mapa de satélite com matas em verde e zonas de perigo em vermelho ao redor do endereço"></div>
  <p class="rmap__legend"><i class="lg lg--area"></i> mata / área natural <i class="lg lg--danger"></i> zona de perigo: rua ou rodovia junto da mata, ou perto de alerta do banco <i class="lg lg--alert"></i> alerta do banco <i class="lg lg--road"></i> rodovia <i class="lg lg--me"></i> você · ${res.shapes.areas.length} área(s) natural(is), ${res.dangerN || 0} via(s) em perigo e ${res.shapes.roads.length} trecho(s) de rodovia no OpenStreetMap</p>
  <p class="note">Verde = matas e vegetação mapeadas no OpenStreetMap. Vermelho = onde o animal pode cruzar (via a até 400 m de mata) e onde há alertas do seu banco. É um indicador, não uma medição de atropelamentos. O OpenStreetMap pode estar incompleto (mata recém-mapeada e estrada rural às vezes faltam): compare com a imagem de satélite e use os links abaixo para ver desmatamento recente.</p>
  <p class="rmap__links">${mapLinks(res.place.lat, res.place.lon).map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`).join(' · ')}</p></section>`;

export async function drawMap(root, res) {
  const el = root.querySelector('#risk-map'); if (!el) return;
  let L; try { L = await loadLeaflet(); } catch (e) { el.innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
  if (current) { try { current.remove(); } catch { /* já removido */ } current = null; }
  const { lat, lon } = res.place, R = res.radiusKm * 1000;
  const map = L.map(el, { zoomControl: true, attributionControl: true, preferCanvas: true }); current = map;
  const tiles = Object.fromEntries(BASEMAPS.map((b) => [b.id, L.tileLayer(b.url, { attribution: b.attr, maxZoom: b.maxZoom, maxNativeZoom: b.maxNativeZoom || b.maxZoom })]));
  map.fitBounds(L.latLng(lat, lon).toBounds(R * 2.1)); // a vista precisa existir antes de desenhar as camadas
  let base = 'esri'; tiles.esri.addTo(map);
  const ov = { areas: L.layerGroup(), roads: L.layerGroup(), danger: L.layerGroup(), alerts: L.layerGroup() }, order = ['areas', 'roads', 'danger', 'alerts'];
  const GREEN = '#2EE59D', RED = '#FF2D55';
  // Verde: matas e áreas naturais
  res.shapes.areas.forEach((a) => a.lines.forEach((ln) => L.polygon(ln, { color: GREEN, weight: 2, fillColor: GREEN, fillOpacity: 0.32 }).bindTooltip(`${a.name} · ${a.type}`).addTo(ov.areas)));
  // Rodovias comuns em claro; as que estão em zona de perigo vão em vermelho
  res.shapes.roads.forEach((r) => (r.danger
    ? L.polyline(r.line, { color: RED, weight: 5, opacity: 0.95 }).bindTooltip(`${r.name || 'Rodovia'} · zona de perigo: ${r.why}`).addTo(ov.danger)
    : L.polyline(r.line, { color: '#EAF0FF', weight: 2.5, opacity: 0.85 }).bindTooltip(r.name || 'Rodovia').addTo(ov.roads)));
  (res.shapes.streets || []).forEach((r) => L.polyline(r.line, { color: RED, weight: 4, opacity: 0.9 }).bindTooltip(`${r.name || 'Rua'} · zona de perigo: ${r.why}`).addTo(ov.danger));
  // Vermelho: zonas ao redor de alertas do banco (com coordenada) e os próprios alertas
  const pins = (res.recs.pins || []).slice(0, 120);
  pins.filter((p) => !p.approx).forEach((p) => L.circle(p.ll, { radius: 500, color: RED, weight: 1, dashArray: '4 4', fillColor: RED, fillOpacity: 0.2 }).addTo(ov.danger));
  pins.forEach((p) => L.circleMarker(p.ll, { radius: 7, color: '#fff', weight: 1.5, fillColor: RED, fillOpacity: 0.95 }).bindTooltip(`${p.species} · ${p.date}${p.city ? ` · ${p.city}` : ''}${p.approx ? ' (posição aproximada: centro da cidade)' : ''}`).addTo(ov.alerts));
  order.forEach((k) => ov[k].addTo(map));
  L.circle([lat, lon], { radius: R, color: '#4DA3FF', weight: 1.5, dashArray: '6 6', fill: false }).addTo(map);
  if (res.place.accuracy) L.circle([lat, lon], { radius: res.place.accuracy, color: '#4DA3FF', weight: 1, fillColor: '#4DA3FF', fillOpacity: 0.18 }).addTo(map);
  L.circleMarker([lat, lon], { radius: 9, color: '#fff', weight: 2.5, fillColor: '#4DA3FF', fillOpacity: 1 }).bindTooltip(res.place.accuracy != null ? 'Você está aqui' : res.place.short, { permanent: res.place.accuracy != null, direction: 'top', offset: [0, -8] }).addTo(map);
  const restack = () => order.forEach((k) => map.hasLayer(ov[k]) && ov[k].eachLayer((l) => l.bringToFront && l.bringToFront()));
  root.querySelectorAll('[data-base]').forEach((b) => b.addEventListener('click', () => {
    map.removeLayer(tiles[base]); base = b.dataset.base; tiles[base].addTo(map).bringToBack();
    root.querySelectorAll('[data-base]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  root.querySelectorAll('[data-ov]').forEach((c) => c.addEventListener('change', () => { if (c.checked) ov[c.dataset.ov].addTo(map); else map.removeLayer(ov[c.dataset.ov]); restack(); }));
  setTimeout(() => map.invalidateSize(), 80);
}
