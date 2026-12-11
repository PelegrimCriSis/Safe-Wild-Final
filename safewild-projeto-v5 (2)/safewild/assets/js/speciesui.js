// Linha de espécie: nome popular em destaque (ex.: Tatu-peludo) e, EMBAIXO, o nome científico em itálico.
// Sem nome popular cadastrado, o científico vira o título e a linha avisa.
import { esc } from './util.js';

const nf = (n) => Number(n).toLocaleString('pt-BR');
export const spName = (common, sci, quiet = false) => `<span class="sp__n">${common ? `<b>${esc(common)}</b><i>${esc(sci)}</i>` : `<b><i>${esc(sci)}</i></b>${quiet ? '' : '<small>sem nome popular cadastrado</small>'}`}</span>`;
export const spItem = (common, sci, count, quiet = false) => `<li class="sp">${spName(common, sci, quiet)}${count != null ? `<em>${nf(count)}</em>` : ''}</li>`;
