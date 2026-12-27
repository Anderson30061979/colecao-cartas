// Consulta do estoque: entende nome, número, "132/128" e idioma, e soma as cópias por idioma.
import { plain, numberKey, matchesTotal } from './catalog.js';
import { LANGS } from './ui.js';

const LANGUAGE = { portugues: 'pt', pt: 'pt', ingles: 'en', en: 'en', japones: 'ja', ja: 'ja', jp: 'ja' };

// known: código da carta -> carta do catálogo, para achar pelo total impresso e pelo nome em outro idioma.
export function stockQuery(text) {
  const out = { language: '', words: [], numbers: [] };
  for (const w of plain(text).split(/\s+/).filter(Boolean)) {
    const n = w.match(/^([a-z]{0,4}\d+[a-z]?)(?:\/([a-z0-9-]*))?$/);
    if (LANGUAGE[w]) out.language = LANGUAGE[w];
    else if (n) out.numbers.push({ word: w, id: numberKey(n[1]), of: n[2] || null });
    else out.words.push(w);
  }
  return out;
}
export function stockMatch(list, query, known) {
  const c = list[0], card = known?.get(c.card_id);
  const set = plain(`${c.set_name} ${card?.setName ?? ''} ${c.set_id}`).split(/[^a-z0-9.]+/);
  const key = plain(`${c.name} ${c.set_name} ${c.set_id} ${card?.setName ?? ''} ${card?.names?.join(' ') ?? ''}`);
  return query.words.every(w => key.includes(w)) && query.numbers.every(n =>
    (numberKey(c.local_id) === n.id && (!n.of || (/^\d+$/.test(n.of) && !card?.official) || matchesTotal(n.of, card?.official, c.set_id))) || (!n.word.includes('/') && set.includes(n.word)));
}

// [['pt', 1], ['en', 1]], na ordem português, inglês, japonês.
export const byLanguage = list => Object.keys(LANGS).map(k => [k, list.filter(i => i.language === k).reduce((n, i) => n + i.quantity, 0)]).filter(x => x[1]);
export const languageText = list => byLanguage(list).map(([k, n]) => `${n} em ${LANGS[k].toLowerCase()}`).join(', ').replace(/, ([^,]*)$/, ' e $1');
