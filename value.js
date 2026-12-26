// Valor estimado em reais: preço internacional x câmbio x fator do estado da carta.
import { referencePrices, cardDetails } from './catalog.js';

export const CONDITIONS = { M: 'M: perfeita', NM: 'NM: quase perfeita', SP: 'SP: pouco usada', MP: 'MP: usada', HP: 'HP: muito usada', D: 'D: danificada' };

// Parte do preço de uma carta NM que cada estado costuma manter. São estimativas nossas, no meio das faixas de
// dois guias que divergem entre si: rarecandy.com/blog/pokemon-card-condition-guide e
// eyevotcg.com/blog/pokemon-card-condition-guide. Ajuste aqui conforme as trocas reais.
export const FACTORS = { M: 1, NM: 1, SP: 0.75, MP: 0.5, HP: 0.3, D: 0.1 };

// Roteiro de avaliação: vale a pior resposta. Nunca devolve "M", que pede análise profissional.
export const CHECKS = [
  ['Dobras e danos', [['NM', 'Nenhum'], ['MP', 'Marca leve, só vista contra a luz'], ['HP', 'Vinco leve visível'], ['D', 'Vinco forte, rasgo, água ou escrita']]],
  ['Bordas (olhe o verso)', [['NM', 'Sem branco, ou um pontinho'], ['SP', 'Branco leve em um ou dois lados'], ['MP', 'Branco em vários lados'], ['HP', 'Branco forte nos quatro lados']]],
  ['Cantos', [['NM', 'Vivos'], ['SP', 'Levemente gastos'], ['MP', 'Arredondados'], ['HP', 'Deformados ou descascando']]],
  ['Superfície', [['NM', 'Sem riscos'], ['SP', 'Riscos só ao inclinar'], ['MP', 'Riscos visíveis de frente'], ['HP', 'Riscos fundos ou brilho perdido']]]
];
const ORDER = Object.keys(CONDITIONS);
export const worst = answers => answers.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a), 'NM');

// Usado só se o Banco Central não responder e não houver cópia no aparelho. A tela mostra a data e avisa.
const LAST_KNOWN = { USD: 5.6779, EUR: 6.0765, date: '24/12/2026', stale: true };
const KEY = 'cambio-v1';
const SERIES = { USD: 1, EUR: 21619 }; // Banco Central, séries diárias de venda
let pending = null;
export function exchange() {
  pending ??= (async () => {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* sem cópia */ }
    if (saved && Date.now() - saved.at < 6 * 36e5) return saved;
    try {
      const [USD, EUR] = await Promise.all(Object.values(SERIES).map(async s => {
        const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${s}/dados/ultimos/1?formato=json`;
        const ask = () => fetch(url, { signal: AbortSignal.timeout(8000) }).then(res => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); });
        const [row] = await ask().catch(ask); // o serviço às vezes falha na primeira
        const rate = Number(row.valor);
        if (!(rate > 0)) throw new Error('câmbio inválido');
        return { rate, date: row.data };
      }));
      const fresh = { USD: USD.rate, EUR: EUR.rate, date: USD.date, at: Date.now() };
      try { localStorage.setItem(KEY, JSON.stringify(fresh)); } catch { /* segue sem cópia */ }
      return fresh;
    } catch {
      setTimeout(() => { pending = null; }, 60000); // tenta de novo em um minuto
      return saved ? { ...saved, stale: true } : LAST_KNOWN;
    }
  })();
  return pending;
}

export const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Valor de uma carta em reais nos dois mercados, já com o estado. O preço brasileiro digitado vale como está.
export function estimate(details, rates, { variant, condition, price_br }) {
  if (price_br != null) return { eu: price_br, us: price_br, low: price_br, high: price_br, local: true };
  if (!rates) return null;
  const all = referencePrices(details, variant);
  const pick = currency => {
    const list = all.filter(p => p.currency === currency);
    const same = list.filter(p => p.variant === variant);
    const values = (same.length ? same : list).map(p => p.value * rates[currency] * FACTORS[condition]);
    return values.length ? Math.min(...values) : null; // acabamento sem preço próprio: usa o menor, por prudência
  };
  const eur = pick('EUR'), usd = pick('USD');
  if (eur == null && usd == null) return null;
  const eu = eur ?? usd, us = usd ?? eur;
  const low = Math.min(eu, us), high = Math.max(eu, us);
  return { eu, us, low, high, single: eur == null || usd == null, gap: high > 5 && high > 2 * low };
}
const rate = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const rateText = r => `Dólar a R$ ${rate(r.USD)} e euro a R$ ${rate(r.EUR)}, Banco Central, ${r.date}${r.stale ? ' (não foi possível atualizar agora)' : ''}.`;
export const range = v => (brl(v.low) === brl(v.high) ? brl(v.low) : `${brl(v.low)} a ${brl(v.high)}`);
export const signed = n => (Math.abs(n) < 0.005 ? '' : n > 0 ? '+' : '−') + brl(Math.abs(n));

// Busca o preço e estima uma carta do estoque ou de uma troca. Nunca falha: devolve { failed } ou { none }.
export async function worth(item) {
  try {
    if (item.price_br != null) return estimate(null, null, item);
    const [details, rates] = await Promise.all([cardDetails(item.card_id, item.catalog), exchange()]);
    return { ...(estimate(details, rates, item) ?? { none: true }), raw: rawPrices(details, rates, item) };
  } catch { return { failed: true }; }
}
function rawPrices(details, rates, { variant }) {
  const all = referencePrices(details, variant);
  const of = c => all.find(p => p.currency === c && p.variant === variant)?.value ?? all.find(p => p.currency === c)?.value ?? null;
  return { eur: of('EUR'), usd: of('USD'), eur_brl: rates.EUR, usd_brl: rates.USD };
}

// Acima deste valor por carta, em reais, a troca pede autorização dos pais.
export const PARENT_LIMIT = 50;
// Confere o maior valor conhecido da carta: um preço no Brasil digitado baixo não esconde o internacional.
// Sem nenhum preço, também pede, porque o valor é desconhecido. Devolve 'above', 'unknown' ou null.
export async function parentCheck(item) {
  const known = [];
  if (item.price_br != null) known.push(item.price_br);
  const v = await worth({ ...item, price_br: null });
  if (v.high != null) known.push(v.high);
  if (!known.length) return 'unknown';
  return Math.max(...known) > PARENT_LIMIT ? 'above' : null;
}

// Soma uma lista de { value, qty }. As contagens são em cópias.
export function sumWorth(list) {
  const out = { eu: 0, us: 0, unpriced: 0, failed: 0, gap: 0, single: 0, local: 0 };
  for (const { value: v, qty } of list) {
    if (v.failed || v.none) { out.unpriced += qty; if (v.failed) out.failed += qty; continue; }
    out.eu += v.eu * qty;
    out.us += v.us * qty;
    for (const k of ['gap', 'single', 'local']) if (v[k]) out[k] += qty;
  }
  return out;
}

export async function worthAll(items, onStep) {
  const values = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { // poucas consultas por vez, para não sobrecarregar a TCGdex
    while (next < items.length) {
      const it = items[next++];
      values.set(it.id, await worth(it));
      onStep?.(values.size);
    }
  }));
  return values;
}
