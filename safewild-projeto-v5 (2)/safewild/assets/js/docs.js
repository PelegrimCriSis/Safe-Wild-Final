// Leitura de documentos no navegador, sem backend: devolve { text, tables, note }.
//  text   = texto corrido do arquivo (para o extrator de espécies, cidades e datas)
//  tables = tabelas encontradas (matriz de linhas) — planilhas e tabelas de Word/HTML viram linhas de dados
//  note   = aviso opcional (ex.: formato antigo lido de forma aproximada)
// Só o PDF usa biblioteca (pdf.js, em assets/vendor, carregada sob demanda). O resto é ZIP+XML ou texto.

export const DOC_EXT = /\.(pdf|docx|docm|dotx|xlsx|xlsm|pptx|ppsx|odt|ods|odp|rtf|html?|xhtml|epub|txt|md|xml|doc|xls|ppt)$/i;
const decode = (u8) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('windows-1252').decode(u8); } };
const ext = (n) => (String(n).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
const clean = (s) => s.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// ---------- ZIP completo (docx, xlsx, pptx, odt, epub...) ----------
function zipList(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf); let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('O arquivo não é um pacote ZIP válido (pode estar corrompido).');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = new Map();
  for (let k = 0; k < n && dv.getUint32(p, true) === 0x02014b50; k++) {
    const flag = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    out.set(name, { name, method, flag, data: u8.subarray(start, start + size) });
  }
  return out;
}
async function zipRead(en) {
  if (!en) return null;
  if (en.flag & 1) throw new Error('O arquivo está protegido por senha. Remova a senha e tente de novo.');
  if (en.method === 0) return en.data;
  if (en.method !== 8) throw new Error('Tipo de compressão não suportado.');
  return new Uint8Array(await new Response(new Blob([en.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
const zipText = async (z, name) => { const b = await zipRead(z.get(name)); return b ? decode(b) : ''; };
const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const byNum = (a, b) => (+(a.match(/(\d+)\.\w+$/)?.[1] || 0)) - (+(b.match(/(\d+)\.\w+$/)?.[1] || 0));
const kids = (el) => Array.from(el.children || []);

// ---------- Tabelas ----------
const cellText = (c) => clean(c.textContent || '');
function pickTables(tables) { return tables.filter((t) => t.length >= 2 && Math.max(...t.map((r) => r.length)) >= 2); }
// Converte números seriais do Excel em data ISO, nas colunas cujo cabeçalho parece "data".
export function fixExcelDates(tables) {
  return tables.map((t) => {
    const head = (t[0] || []).map((h) => String(h ?? ''));
    const cols = head.map((h, i) => (/data|date|dia|quando/i.test(h) ? i : -1)).filter((i) => i >= 0);
    if (!cols.length) return t;
    return t.map((r, ri) => (ri === 0 ? r : r.map((v, ci) => {
      if (!cols.includes(ci) || v === '' || v == null || !/^\d{5}(\.\d+)?$/.test(String(v).trim())) return v;
      const n = +v; if (n < 25000 || n > 60000) return v;
      return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
    })));
  });
}

// ---------- DOCX ----------
function wordParagraph(p) {
  let s = '';
  const walk = (n) => { for (const c of kids(n)) {
    const t = c.tagName;
    if (t === 'w:t') s += c.textContent; else if (t === 'w:tab') s += '\t'; else if (t === 'w:br' || t === 'w:cr') s += '\n'; else if (t !== 'w:pPr' && t !== 'w:rPr') walk(c);
  } };
  walk(p); return s;
}
function wordBody(root) {
  const text = [], tables = [];
  const block = (n) => { for (const c of kids(n)) {
    if (c.tagName === 'w:p') text.push(wordParagraph(c));
    else if (c.tagName === 'w:tbl') {
      const rows = kids(c).filter((r) => r.tagName === 'w:tr').map((r) => kids(r).filter((x) => x.tagName === 'w:tc').map((tc) => kids(tc).filter((x) => x.tagName === 'w:p').map(wordParagraph).join(' ').trim()));
      tables.push(rows); rows.forEach((r) => text.push(r.join(' | ')));
    } else if (['w:sdt', 'w:sdtContent', 'w:body', 'w:ins', 'w:smartTag'].includes(c.tagName)) block(c);
  } };
  block(root); return { text: text.join('\n'), tables };
}
async function readDocx(buf) {
  const z = zipList(buf), main = z.has('word/document.xml') ? 'word/document.xml' : [...z.keys()].find((k) => /^word\/document/.test(k));
  if (!main) throw new Error('Não achei o corpo do documento Word.');
  const d = xml(await zipText(z, main)), body = d.getElementsByTagName('w:body')[0] || d.documentElement, r = wordBody(body);
  const extra = []; for (const k of [...z.keys()].filter((k) => /^word\/(footnotes|endnotes)\.xml$/.test(k))) extra.push(wordBody(xml(await zipText(z, k)).documentElement).text);
  return { text: [r.text, ...extra].join('\n'), tables: r.tables };
}

// ---------- XLSX ----------
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
async function readXlsx(buf) {
  const z = zipList(buf), shared = [];
  if (z.has('xl/sharedStrings.xml')) for (const si of Array.from(xml(await zipText(z, 'xl/sharedStrings.xml')).getElementsByTagName('si'))) shared.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent).join(''));
  const sheets = [...z.keys()].filter((k) => /^xl\/worksheets\/[^/]+\.xml$/.test(k)).sort(byNum), tables = [];
  for (const name of sheets) {
    const rows = [];
    for (const row of Array.from(xml(await zipText(z, name)).getElementsByTagName('row'))) {
      const cells = [];
      for (const c of Array.from(row.getElementsByTagName('c'))) {
        const i = colIndex(c.getAttribute('r') || ''), t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        cells[i >= 0 ? i : cells.length] = t === 's' ? (shared[+v] ?? '') : t === 'inlineStr' ? Array.from(c.getElementsByTagName('t')).map((x) => x.textContent).join('') : v;
      }
      if (cells.some((x) => x !== undefined && x !== '')) rows.push(Array.from(cells, (x) => (x ?? '')));
    }
    if (rows.length) tables.push(rows);
  }
  const fixed = fixExcelDates(tables);
  return { text: fixed.map((t) => t.map((r) => r.join(' | ')).join('\n')).join('\n\n'), tables: fixed };
}

// ---------- PPTX ----------
async function readPptx(buf) {
  const z = zipList(buf), out = [];
  for (const k of [...z.keys()].filter((k) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(k)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    for (const p of Array.from(xml(await zipText(z, k)).getElementsByTagName('a:p'))) out.push(Array.from(p.getElementsByTagName('a:t')).map((t) => t.textContent).join(''));
    out.push('');
  }
  return { text: out.join('\n'), tables: [] };
}

// ---------- OpenDocument (odt, ods, odp) ----------
async function readOdf(buf) {
  const z = zipList(buf), d = xml(await zipText(z, 'content.xml')), text = [], tables = [];
  const para = (el) => { let s = ''; for (const n of Array.from(el.childNodes)) { if (n.nodeType === 3) s += n.nodeValue; else if (n.nodeName === 'text:s') s += ' '.repeat(+n.getAttribute('text:c') || 1); else if (n.nodeName === 'text:tab') s += '\t'; else if (n.nodeName === 'text:line-break') s += '\n'; else s += para(n); } return s; };
  for (const tb of Array.from(d.getElementsByTagName('table:table'))) {
    const rows = [];
    for (const tr of Array.from(tb.getElementsByTagName('table:table-row'))) {
      const row = [];
      for (const c of kids(tr).filter((x) => x.nodeName === 'table:table-cell' || x.nodeName === 'table:covered-table-cell')) {
        const rep = Math.min(+c.getAttribute('table:number-columns-repeated') || 1, 60);
        const val = c.getAttribute('office:date-value') || c.getAttribute('office:value') || Array.from(c.getElementsByTagName('text:p')).map(para).join(' ');
        for (let i = 0; i < rep; i++) row.push(val);
      }
      while (row.length && row[row.length - 1] === '') row.pop();
      if (row.length) rows.push(row);
    }
    if (rows.length) tables.push(rows);
  }
  const insideTable = (el) => { for (let n = el.parentNode; n; n = n.parentNode) if (n.nodeName === 'table:table') return true; return false; };
  for (const p of Array.from(d.getElementsByTagName('*')).filter((e) => (e.nodeName === 'text:p' || e.nodeName === 'text:h') && !insideTable(e))) text.push(para(p));
  tables.forEach((t) => t.forEach((r) => text.push(r.join(' | '))));
  return { text: text.join('\n'), tables };
}

// ---------- HTML / XML / EPUB ----------
function htmlToText(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script,style,noscript,template,nav').forEach((n) => n.remove());
  const tables = Array.from(d.querySelectorAll('table')).map((t) => Array.from(t.querySelectorAll('tr')).map((tr) => Array.from(tr.children).filter((c) => /^(td|th)$/i.test(c.tagName)).map(cellText)));
  d.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  d.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,section,article,blockquote,pre').forEach((b) => b.append('\n'));
  d.querySelectorAll('td,th').forEach((c) => c.append(' | '));
  return { text: d.body?.textContent || '', tables };
}
async function readEpub(buf) {
  const z = zipList(buf), files = [...z.keys()].filter((k) => /\.(x?html?)$/i.test(k)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), text = [], tables = [];
  for (const k of files) { const r = htmlToText(await zipText(z, k)); text.push(r.text); tables.push(...r.tables); }
  return { text: text.join('\n\n'), tables };
}

// ---------- RTF ----------
const SKIP_RTF = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'footnote', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'fldinst', 'object', 'xmlnstbl']);
export function rtfToText(src) {
  let out = '', depth = 0, skipAt = -1, uc = 1, skipChars = 0;
  const stack = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') { stack.push(uc); depth++; continue; }
    if (ch === '}') { if (skipAt === depth) skipAt = -1; depth--; uc = stack.pop() ?? 1; continue; }
    if (ch === '\\') {
      const nx = src[i + 1];
      if (nx === '\\' || nx === '{' || nx === '}') { if (skipAt < 0 && !skipChars) out += nx; i++; continue; }
      if (nx === '*') { if (skipAt < 0) skipAt = depth; i++; continue; }
      if (nx === "'") { const h = src.substr(i + 2, 2); if (skipAt < 0) { if (skipChars) skipChars--; else out += String.fromCharCode(parseInt(h, 16)); } i += 3; continue; }
      if (nx === '~') { if (skipAt < 0) out += ' '; i++; continue; }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i, i + 40));
      if (!m) { i++; continue; }
      const [full, w, arg] = m; i += full.length - 1;
      if (SKIP_RTF.has(w) && skipAt < 0) { skipAt = depth; continue; }
      if (skipAt >= 0) continue;
      if (w === 'par' || w === 'line' || w === 'row' || w === 'sect') out += '\n'; else if (w === 'tab' || w === 'cell') out += w === 'cell' ? ' | ' : '\t';
      else if (w === 'uc') uc = +arg; else if (w === 'u') { let c = +arg; if (c < 0) c += 65536; out += String.fromCharCode(c); skipChars = uc; }
      continue;
    }
    if (skipAt >= 0 || ch === '\r' || ch === '\n') continue;
    if (skipChars) { skipChars--; continue; }
    out += ch;
  }
  return out;
}

// ---------- Formatos antigos (.doc, .xls, .ppt): leitura aproximada, só do texto legível ----------
function binaryStrings(u8) {
  const runs = [], push = (s) => { s = s.trim(); if (s.length >= 4 && /[A-Za-zÀ-ú]{3}/.test(s)) runs.push(s); };
  let cur = '';
  for (let i = 0; i + 1 < u8.length; i += 2) { const c = u8[i] | (u8[i + 1] << 8); if ((c >= 32 && c < 0x250) || c === 9 || c === 13 || c === 10) cur += c === 13 ? '\n' : String.fromCharCode(c); else { push(cur); cur = ''; } }
  push(cur); cur = '';
  for (let i = 0; i < u8.length; i++) { const c = u8[i]; if ((c >= 32 && c < 127) || (c >= 192 && c < 256) || c === 9 || c === 13 || c === 10) cur += c === 13 ? '\n' : String.fromCharCode(c); else { push(cur); cur = ''; } }
  push(cur);
  return [...new Set(runs)].join('\n');
}

// ---------- PDF (pdf.js sob demanda) ----------
let pdfLib = null;
function loadPdfJs() {
  if (pdfLib) return pdfLib;
  pdfLib = new Promise((ok, fail) => {
    if (window.pdfjsLib) return ok(window.pdfjsLib);
    const s = Object.assign(document.createElement('script'), { src: new URL('../vendor/pdf.min.js', import.meta.url).href });
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.js', import.meta.url).href; ok(window.pdfjsLib); };
    s.onerror = () => { pdfLib = null; fail(new Error('Não consegui carregar o leitor de PDF (assets/vendor/pdf.min.js).')); };
    document.head.append(s);
  });
  return pdfLib;
}
async function readPdf(buf, progress) {
  const lib = await loadPdfJs();
  let pdf;
  try { pdf = await lib.getDocument({ data: new Uint8Array(buf) }).promise; }
  catch (e) { throw new Error(e?.name === 'PasswordException' ? 'O PDF está protegido por senha. Remova a senha e tente de novo.' : 'Não consegui abrir este PDF (arquivo corrompido ou fora do padrão).'); }
  const pages = [], max = Math.min(pdf.numPages, 400);
  for (let n = 1; n <= max; n++) {
    progress?.(`Lendo o PDF: página ${n} de ${max}…`);
    const tc = await (await pdf.getPage(n)).getTextContent();
    pages.push(tc.items.map((it) => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join(''));
  }
  const text = pages.join('\n\n'), note = [];
  if (pdf.numPages > max) note.push(`só as primeiras ${max} páginas foram lidas (o PDF tem ${pdf.numPages})`);
  if (text.replace(/\s/g, '').length < 40 * Math.min(max, 3)) note.push('quase não há texto selecionável: o PDF parece ser uma imagem escaneada, e o site não faz OCR (reconhecimento de texto em imagem)');
  return { text, tables: [], note: note.join('; '), pages: pdf.numPages };
}

// ---------- Entrada ----------
// Lê qualquer formato suportado. `buf` é um ArrayBuffer; `name` é o nome do arquivo (a extensão decide o leitor).
export async function readDocument(buf, name, progress) {
  const e = ext(name), u8 = new Uint8Array(buf);
  const isZip = u8[0] === 0x50 && u8[1] === 0x4b, isPdf = u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46, isOle = u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0;
  let r;
  if (e === 'pdf' || isPdf) r = await readPdf(buf, progress);
  else if (['docx', 'docm', 'dotx'].includes(e)) r = await readDocx(buf);
  else if (['xlsx', 'xlsm'].includes(e)) r = await readXlsx(buf);
  else if (['pptx', 'ppsx'].includes(e)) r = await readPptx(buf);
  else if (['odt', 'ods', 'odp'].includes(e)) r = await readOdf(buf);
  else if (e === 'epub') r = await readEpub(buf);
  else if (e === 'rtf' || (u8[0] === 0x7b && decode(u8.subarray(0, 5)) === '{\\rtf')) r = { text: rtfToText(decode(u8)), tables: [] };
  else if (['html', 'htm', 'xhtml'].includes(e)) r = htmlToText(decode(u8));
  else if (['doc', 'xls', 'ppt'].includes(e) || isOle) r = { text: binaryStrings(u8), tables: [], note: `formato antigo (.${e || 'ole'}): li só o texto legível, sem tabelas nem estrutura. Se puder, salve como .docx, .xlsx ou .pptx e importe de novo` };
  else if (e === 'xml') r = { text: Array.from(xml(decode(u8)).getElementsByTagName('*')).filter((n) => !n.children.length).map((n) => n.textContent).join('\n'), tables: [] };
  else if (isZip && !e) throw new Error('ZIP sem extensão reconhecida.');
  else r = { text: decode(u8), tables: [] };
  return { text: clean(r.text || ''), tables: pickTables(r.tables || []), note: r.note || '', pages: r.pages };
}
