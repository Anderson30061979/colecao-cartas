// Cidades brasileiras por código do IBGE. O banco guarda só o código; nome e distância saem daqui.
import { el } from './ui.js';

let loading;
// { uf: [[código, nome, latitude, longitude], ...] } e um índice por código.
export function loadCities() {
  loading ??= fetch('cidades.json').then(r => { if (!r.ok) throw new Error(); return r.json(); })
    .then(states => ({ states, byCode: new Map(Object.entries(states).flatMap(([uf, list]) => list.map(([code, name, lat, lon]) => [code, { code, name, uf, lat, lon }]))) }))
    .catch(() => { loading = null; throw new Error('Não foi possível carregar as cidades. Verifique a conexão.'); });
  return loading;
}

// Distância em linha reta entre os centros das cidades, em km.
export function distance(a, b) {
  const rad = d => d * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
// Texto de proximidade e ordem. mine e theirs podem faltar: cidade é opcional.
export function nearness(mine, theirs) {
  if (!theirs) return { km: Infinity, text: 'Cidade não informada' };
  const place = `${theirs.name}, ${theirs.uf}`;
  if (!mine) return { km: Infinity, text: place };
  if (mine.code === theirs.code) return { km: 0, text: `${place}. Mesma cidade que vocês` };
  const km = distance(mine, theirs);
  return { km, text: `${place}. A cerca de ${Math.max(1, Math.round(km)).toLocaleString('pt-BR')} km em linha reta` };
}

// Dois campos: estado e cidade. value() devolve o código, ou null para quem prefere não informar.
export function cityPicker({ states, byCode }, current) {
  const now = byCode.get(current);
  const city = el('select', { id: 'city' });
  const fill = (uf, code) => {
    label.hidden = !uf;
    city.required = Boolean(uf);
    city.replaceChildren(el('option', { value: '' }, 'Escolha a cidade'), ...(states[uf] ?? []).map(([c, name]) => el('option', { value: c, selected: c === code }, name)));
  };
  const state = el('select', { id: 'state', onchange: () => fill(state.value) }, el('option', { value: '' }, 'Prefiro não informar'),
    Object.keys(states).map(uf => el('option', { value: uf, selected: uf === now?.uf }, uf)));
  const label = el('label', {}, 'Cidade', city);
  fill(now?.uf, now?.code);
  return { fields: [el('label', {}, 'Estado', state), label], value: () => (state.value ? Number(city.value) : null) };
}
