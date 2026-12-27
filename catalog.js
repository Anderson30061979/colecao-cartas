// Catálogo de cartas e preços de referência: https://tcgdex.dev (gratuito, sem chave).
import { toWest, toJapan, japanPromos, westNames } from './japan30.js';
const API = 'https://api.tcgdex.net/v2/';
const DAY = 864e5;
const memory = new Map();

async function getJson(path, maxAge = 0) {
  const url = API + path;
  const cache = 'caches' in self ? await caches.open('catalogo-v1').catch(() => null) : null;
  const stored = await cache?.match(url);
  const age = stored ? Date.now() - Number(stored.headers.get('x-saved')) : Infinity;
  if (age < maxAge) return stored.json();
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    if (maxAge) await cache?.put(url, new Response(text, { headers: { 'x-saved': String(Date.now()) } })).catch(() => {});
    return JSON.parse(text);
  } catch (e) {
    if (stored) return stored.json(); // sem internet: usa a última cópia
    throw e;
  }
}

export const setIdOf = id => id.slice(0, id.lastIndexOf('-'));
export const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const numberKey = s => String(s).replace(/^0+(?=\d)/, '').toLowerCase();
const byNumber = (a, b) => a.localId.localeCompare(b.localId, 'pt', { numeric: true });

// As promocionais dos produtos de 30 anos saíram com numeração MEP, fora da coleção principal.
// 094 a 110, segundo Bulbapedia e billsarchive.com; a TCGdex não faz essa ligação.
const PROMO_30 = { id: '30th-promo', name: 'Promocionais de 30 Anos (MEP 094 a 110)', from: 94, to: 110 };
const PROMO_30_JA = { id: 'M6a-promo', name: 'Promocionais de 30 Anos, Japão (M-P 101 a 127, 131 e 132)' };
const NAMES = { mep: 'Promocionais Megaevolução (MEP)', 'M-P': 'Promocionais Megaevolução, Japão (M-P)', M6a: 'Celebração de 30 Anos, Japão (M6a)', MF: '30 Anos, Japão: baralho Espeon e Umbreon (MF)' };

// Devolve { sets, cards } de um idioma. Em português, o que falta é completado com o cadastro em inglês.
export function loadCatalog(lang) {
  if (!memory.has(lang)) {
    memory.set(lang, build(lang).catch(e => { memory.delete(lang); throw e; }));
  }
  return memory.get(lang);
}

async function build(lang) {
  const base = lang === 'ja' ? 'ja' : 'en';
  const [cards, sets, digital, own, ownSets] = await Promise.all([
    getJson(base + '/cards', DAY),
    getJson(base + '/sets', DAY),
    base === 'en' ? getJson('en/series/tcgp', DAY) : { sets: [] },
    lang !== 'en' ? getJson('pt/cards', DAY) : [], // no japonês, serve às cartas de 30 anos, que têm par ocidental
    lang === 'pt' ? getJson('pt/sets', DAY) : []
  ]);
  const skip = new Set(digital.sets.map(s => s.id)); // o jogo digital Pocket não tem cartas físicas
  const translated = new Map(own.map(c => [c.id, c]));
  const setNames = new Map(ownSets.map(s => [s.id, s.name]));
  const groups = new Map();
  const all = [];
  for (const c of cards) {
    const setId = setIdOf(c.id);
    if (skip.has(setId)) continue;
    const t = lang === 'ja' ? null : translated.get(c.id);
    const west = lang === 'ja' ? translated.get(toWest.get(c.id)) : null; // mesma arte, com nome e imagem ocidentais
    const westName = west?.name ?? (lang === 'ja' ? westNames.get(c.id) : null);
    const card = {
      id: c.id, localId: String(c.localId), setId,
      name: westName ? `${westName} (${c.name})` : t?.name ?? c.name,
      image: t?.image ?? c.image ?? west?.image ?? null,
      catalog: lang === 'pt' && !t ? 'en' : lang,
      twin: toWest.get(c.id) ?? toJapan.get(c.id) ?? null, // código da mesma arte no outro lado (30 anos)
      names: [...new Set([c.name, t?.name ?? westName ?? c.name].map(plain))]
    };
    card.key = card.names.join(' ') + ' ' + setId.toLowerCase(); // aceita também o código, como "mep 098"
    all.push(card);
    if (!groups.has(setId)) groups.set(setId, []);
    groups.get(setId).push(card);
  }
  const list = sets.filter(s => groups.has(s.id)).map(s => ({
    id: s.id, name: NAMES[s.id] ?? setNames.get(s.id) ?? s.name, key: plain([s.name, setNames.get(s.id) ?? '', NAMES[s.id] ?? '', s.id].join(' ')),
    official: s.cardCount.official, cards: groups.get(s.id).sort(byNumber)
  }));
  const first = s => ['MF', 'M6a'].indexOf(s.id); // no japonês, as de 30 anos ficam no alto da lista
  if (lang === 'ja') list.sort((a, b) => first(b) - first(a) || b.id.localeCompare(a.id, 'en', { numeric: true }));
  else list.reverse(); // a API lista da mais antiga para a mais nova
  const setOf = new Map(list.map(s => [s.id, s]));
  for (const c of all) { c.setName = setOf.get(c.setId)?.name ?? c.setId; c.official = setOf.get(c.setId)?.official; }
  list.forEach((s, i) => s.cards.forEach(c => { c.age = i; })); // 0 = coleção mais nova
  const japan = { ...PROMO_30_JA, key: plain(PROMO_30_JA.name + ' promo japones japonesas 30th'), official: 0 };
  const extra = lang === 'ja'
    ? [{ ...japan, cards: (groups.get('M-P') ?? []).filter(c => japanPromos.has(c.id)) }]
    : [{ id: PROMO_30.id, name: PROMO_30.name, key: plain(PROMO_30.name + ' promo mep 30th'), official: 0, cards: (groups.get('mep') ?? []).filter(c => Number(c.localId) >= PROMO_30.from && Number(c.localId) <= PROMO_30.to) }];
  const main = list.findIndex(s => s.id === (lang === 'ja' ? 'M6a' : '30th'));
  if (main >= 0) list.splice(main + 1, 0, ...extra.filter(s => s.cards.length));
  // atalho: em português e inglês, as promocionais japonesas aparecem na lista e abrem no catálogo japonês
  const shortcut = lang === 'ja' || main < 0 ? null : { after: extra[0].id, set: { ...japan, lang: 'ja', cards: [...japanPromos.keys()].map(id => ({ id })) } };
  return { sets: list, cards: all, shortcut };
}

// O que vem depois da barra: o total da coleção ("132/128") ou, nas promocionais japonesas, o código ("101/M-P").
export const matchesTotal = (of, official, setId) => (/^\d+$/.test(of) ? official === Number(of) : plain(setId).replace(/\W/g, '').startsWith(plain(of).replace(/\W/g, '')));

// "pikachu 25", "pikachu 025/128", "101/M-P" ou só "025"
export function searchCards(cards, text, limit = 60) {
  const words = plain(text).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  let number = null;
  const [last, of] = words.at(-1).split('/');
  if (/^[a-z]{0,4}\d+[a-z]?$/.test(last)) { number = numberKey(last); words.pop(); }
  const found = [];
  for (const c of cards) {
    if (number !== null && numberKey(c.localId) !== number) continue;
    if (words.every(w => c.key.includes(w))) found.push(c);
  }
  // com o total impresso ("132/128"), fica só a coleção certa, se houver alguma
  const exact = number !== null && of ? found.filter(c => matchesTotal(of, c.official, c.setId)) : [];
  return (exact.length ? exact : found).sort((a, b) => a.age - b.age).slice(0, limit); // das coleções mais novas para as mais antigas
}

const details = new Map();
export function cardDetails(id, lang) {
  const key = lang + '/' + id;
  if (!details.has(key)) details.set(key, getJson(`${lang}/cards/${encodeURIComponent(id)}`, DAY / 4).catch(e => { details.delete(key); throw e; }));
  return details.get(key);
}
export const imageUrl = (base, size = 'low') => (base ? `${base}/${size}.webp` : null);

// Acabamento mais provável. Os preços da TCGplayer são mais fiéis que o campo "variants".
export function guessVariant(details) {
  const sold = Object.keys(details?.pricing?.tcgplayer ?? {}).map(k => k.toLowerCase());
  if (sold.some(k => k === 'normal' || k === 'unlimited')) return 'normal';
  if (sold.some(k => k.includes('holofoil') && !k.includes('reverse') && !k.startsWith('1st'))) return 'holo';
  const v = details?.variants ?? {};
  return v.normal ? 'normal' : v.holo ? 'holo' : v.reverse ? 'reverse' : 'normal';
}

export function referencePrices(details, variant) {
  const cm = details?.pricing?.cardmarket;
  const tp = details?.pricing?.tcgplayer;
  const out = [];
  // Nas cartas que têm versão comum, os campos "-holo" da Cardmarket são o preço da reverse holo.
  const euro = variant === 'reverse' && details.variants?.normal && cm?.['trend-holo'] ? cm['trend-holo'] : cm?.trend;
  if (euro) out.push({ market: 'Cardmarket (Europa)', currency: 'EUR', value: euro, date: cm.updated });
  const labels = { normal: 'normal', unlimited: 'normal', holofoil: 'holo', 'unlimited-holofoil': 'holo', 'reverse-holofoil': 'reverse', '1st-edition': 'first', '1st-edition-holofoil': 'first' };
  for (const [k, v] of Object.entries(tp ?? {})) {
    if (v?.marketPrice) out.push({ market: `TCGplayer (EUA), ${labels[k] ?? k}`, currency: 'USD', value: v.marketPrice, variant: labels[k], date: tp.updated });
  }
  return out;
}
