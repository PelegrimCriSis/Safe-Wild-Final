// Rede com nova tentativa: serviços públicos (GBIF, Nominatim, Overpass) respondem 429/502/503/504 quando recebem
// muitos pedidos juntos. Aqui cada pedido tenta de novo com pausa crescente e o Overpass troca de servidor espelho.
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const host = (u) => new URL(u).hostname;
const RETRY = new Set([408, 425, 429, 500, 502, 503, 504]);

export async function getJson(url, { tries = 3 } = {}) {
  let status = 0;
  for (let i = 0; i < tries; i++) {
    let r;
    try { r = await fetch(url); } catch { throw new Error(`Sem resposta de ${host(url)} (internet, bloqueio de rede ou bloqueador de anúncios).`); }
    if (r.ok) return r.json();
    status = r.status;
    if (!RETRY.has(status) || i === tries - 1) break;
    await sleep(800 * (i + 1) + Math.random() * 400);
  }
  throw new Error(`${host(url)} respondeu HTTP ${status}`);
}

const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
export async function overpass(query) {
  let last = new Error('Overpass sem resposta');
  for (let round = 0; round < 2; round++) {
    for (const url of MIRRORS) {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` });
        if (!r.ok) { last = new Error(`${host(url)} respondeu HTTP ${r.status}`); continue; }
        const j = await r.json();
        if (j.remark && /error|timed out|out of memory/i.test(j.remark) && !(j.elements || []).length) { last = new Error(`${host(url)}: ${j.remark}`); continue; }
        return j;
      } catch (e) { last = e instanceof TypeError ? new Error(`Sem resposta de ${host(url)}`) : e; }
    }
    await sleep(1500);
  }
  throw last;
}

// Executa tarefas com no máximo `n` ao mesmo tempo (evita rajadas que o GBIF recusa).
export async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
