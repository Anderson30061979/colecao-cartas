// Peças de tela usadas por app.js e trade.js.
import { imageUrl } from './catalog.js';

export const LANGS = { pt: 'Português', en: 'Inglês', ja: 'Japonês' };
export const VARIANTS = { normal: 'Normal', holo: 'Holo (brilhante)', reverse: 'Reverse holo', first: '1ª edição' };

// Cria elementos sempre com texto puro, nunca HTML vindo de fora.
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter(x => x != null && x !== false));
  return n;
}
export const picture = (c, size) => {
  const label = `${c.name} ${c.local_id ?? c.localId}`;
  const src = imageUrl(c.image, size);
  const box = el('span', { className: 'pic' }, src ? '' : label);
  if (src) box.replaceChildren(el('img', { src, alt: label, loading: 'lazy', onerror: () => box.replaceChildren(label) }));
  return box;
};
export const options = (map, value) => Object.entries(map).map(([k, v]) => el('option', { value: k, selected: k === value }, v));
export const total = (list, key = 'quantity') => list.reduce((n, x) => n + x[key], 0);
// Repetida: mais de uma cópia da mesma carta no mesmo idioma; uma fica na coleção. Uma em português e uma em inglês não são repetidas.
// list: versões de uma carta. Devolve [{ language, spare }], na ordem de LANGS.
export const spares = list => Object.keys(LANGS).map(language => ({ language, spare: total(list.filter(i => i.language === language)) - 1 })).filter(x => x.spare > 0);
export const count = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
export const toItem = (c, language, variant = 'normal', condition = 'NM') => ({
  card_id: c.id, catalog: c.catalog, name: c.name, set_id: c.setId, set_name: c.setName,
  local_id: c.localId, image: c.image, language, variant, condition
});
