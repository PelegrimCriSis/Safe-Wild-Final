// Municípios de Mato Grosso do Sul e detecção de cidade em texto livre.
// Lista conferida contra os 79 municípios do estado; confirme com o IBGE antes de publicar.
export const FOCUS_CITY = 'Nova Andradina';

export const MUNICIPIOS = [
  'Água Clara', 'Alcinópolis', 'Amambai', 'Anastácio', 'Anaurilândia', 'Angélica', 'Antônio João', 'Aparecida do Taboado', 'Aquidauana', 'Aral Moreira',
  'Bandeirantes', 'Bataguassu', 'Batayporã', 'Bela Vista', 'Bodoquena', 'Bonito', 'Brasilândia', 'Caarapó', 'Camapuã', 'Campo Grande',
  'Caracol', 'Cassilândia', 'Chapadão do Sul', 'Corguinho', 'Coronel Sapucaia', 'Corumbá', 'Costa Rica', 'Coxim', 'Deodápolis', 'Dois Irmãos do Buriti',
  'Douradina', 'Dourados', 'Eldorado', 'Fátima do Sul', 'Figueirão', 'Glória de Dourados', 'Guia Lopes da Laguna', 'Iguatemi', 'Inocência', 'Itaporã',
  'Itaquiraí', 'Ivinhema', 'Japorã', 'Jaraguari', 'Jardim', 'Jateí', 'Juti', 'Ladário', 'Laguna Carapã', 'Maracaju',
  'Miranda', 'Mundo Novo', 'Naviraí', 'Nioaque', 'Nova Alvorada do Sul', 'Nova Andradina', 'Novo Horizonte do Sul', 'Paraíso das Águas', 'Paranaíba', 'Paranhos',
  'Pedro Gomes', 'Ponta Porã', 'Porto Murtinho', 'Ribas do Rio Pardo', 'Rio Brilhante', 'Rio Negro', 'Rio Verde de Mato Grosso', 'Rochedo', 'Santa Rita do Pardo', 'São Gabriel do Oeste',
  'Selvíria', 'Sete Quedas', 'Sidrolândia', 'Sonora', 'Tacuru', 'Taquarussu', 'Terenos', 'Três Lagoas', 'Vicentina',
];
// Grafias alternativas comuns → nome oficial.
const ALIASES = { Bataiporã: 'Batayporã', 'Rio Verde': 'Rio Verde de Mato Grosso', 'Guia Lopes': 'Guia Lopes da Laguna' };
// Nomes que também são palavras comuns, bairros ou cidades de outros estados: em texto livre só valem com "MS" ou "Mato Grosso do Sul" por perto.
const AMBIGUOUS = new Set(['Jardim', 'Bonito', 'Sonora', 'Miranda', 'Eldorado', 'Caracol', 'Rochedo', 'Rio Negro', 'Costa Rica', 'Angélica', 'Bandeirantes', 'Brasilândia', 'Água Clara', 'Campo Grande', 'Rio Verde', 'Figueirão', 'Vicentina']);

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const INDEX = [...MUNICIPIOS.map((n) => [n, n]), ...Object.entries(ALIASES).map(([a, n]) => [a, n])]
  .map(([alias, name]) => ({ key: norm(alias), name, ambiguous: AMBIGUOUS.has(alias) || AMBIGUOUS.has(name) }))
  .sort((a, b) => b.key.length - a.key.length); // nomes longos primeiro: "Rio Verde de Mato Grosso" antes de "Rio Verde"

export const hasMsContext = (text) => /(^| )(ms|mato grosso do sul)( |$)/.test(norm(text));

// Municípios de MS citados em um texto. ambiguous=true aceita também os nomes ambíguos.
export function findCities(text, { ambiguous = false } = {}) {
  let t = ` ${norm(text)} `;
  const found = [], ctx = hasMsContext(text);
  for (const m of INDEX) {
    if (!t.includes(` ${m.key} `)) continue;
    t = t.split(` ${m.key} `).join('  ');
    if (m.ambiguous && !ambiguous && !ctx) continue;
    if (!found.includes(m.name)) found.push(m.name);
  }
  return found;
}

export const isMsCity = (name) => MUNICIPIOS.some((n) => norm(n) === norm(name));
export const suggestMs = (q) => { const k = norm(q); return k ? MUNICIPIOS.filter((n) => norm(n).split(' ').some((w) => w.startsWith(k)) || norm(n).startsWith(k)) : []; };

// Cidade de uma linha de dados. Ordem: coluna de município (se preenchida) → outras colunas de texto.
// Retorna { name, how } ou null. Se a coluna de município traz uma cidade fora de MS, nada é sobrescrito.
export function detectCity(row, { muCol = '', uf = '', skip = new Set() } = {}) {
  if (uf && !['ms', 'mato grosso do sul'].includes(norm(uf))) return null;
  const own = muCol ? row[muCol] : null;
  if (own != null && String(own).trim() !== '') { const m = findCities(String(own), { ambiguous: true }); return m.length ? { name: m[0], how: 'coluna' } : null; }
  const vals = Object.entries(row).filter(([c, v]) => c !== muCol && !skip.has(c) && typeof v === 'string' && v.length <= 300);
  const rowMs = !!uf || vals.some(([, v]) => hasMsContext(v));
  for (const [, v] of vals) { const m = findCities(v, { ambiguous: rowMs }); if (m.length) return { name: m[0], how: 'texto' }; }
  return null;
}
