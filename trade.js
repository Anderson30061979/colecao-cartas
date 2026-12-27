// Comparador de trocas: soma os dois lados em cada mercado e só então compara.
import { el, picture, options, count, LANGS, VARIANTS, toItem } from './ui.js';
import { loadCatalog, searchCards, plain, cardDetails, guessVariant } from './catalog.js';
import { CONDITIONS, worth, sumWorth, brl, range, signed, parentCheck, PARENT_LIMIT, exchange, rateText } from './value.js';

const KEY = 'troca-v1';
export const FAIR = 0.1; // até 10% de diferença conta como equilibrada
const VERSION = ['card_id', 'language', 'variant', 'condition'];
const same = (a, b) => VERSION.every(k => a[k] === b[k]);

export let draft = { give: [], receive: [] };
try { draft = { give: [], receive: [], ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* começa vazia */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* vale só nesta tela */ } };

export function addToTrade(side, item) {
  const { card_id, catalog, name, set_id, set_name, local_id, image, language, variant, condition, price_br = null } = item;
  const line = { card_id, catalog, name, set_id, set_name, local_id, image, language, variant, condition, price_br, qty: 1 };
  const old = draft[side].find(x => same(x, line));
  if (old) old.qty++; else draft[side].push(line);
  keep();
}
// Começa uma troca nova com este par. O que estava em análise é descartado; o estoque não muda.
export function startTrade(give, receive) {
  clearTrade();
  addToTrade('give', give);
  addToTrade('receive', receive);
}
export function clearTrade() { draft = { give: [], receive: [] }; keep(); }
export async function receiveCard(card, language) {
  const d = await cardDetails(card.id, card.catalog).catch(() => null);
  addToTrade('receive', toItem(card, language, guessVariant(d)));
}

// Compara Europa com Europa e EUA com EUA. Misturar os mercados criaria diferenças falsas.
export function compare(give, receive) {
  const markets = [['Europa', 'eu'], ['EUA', 'us']].map(([label, k]) => {
    const diff = receive[k] - give[k];
    const base = Math.max(give[k], receive[k]);
    return { label, give: give[k], receive: receive[k], diff, pct: base ? diff / base : 0 };
  });
  const signs = markets.map(m => (Math.abs(m.pct) <= FAIR ? 0 : Math.sign(m.diff)));
  let verdict;
  if (give.unpriced || receive.unpriced) verdict = ['Faltam preços para concluir', 'warn'];
  else if (signs[0] !== signs[1] && signs[0] * signs[1] < 0) verdict = ['Os mercados discordam', 'warn'];
  else if (!signs[0] && !signs[1]) verdict = ['Troca equilibrada', 'even'];
  else verdict = (signs[0] || signs[1]) > 0 ? ['Vocês recebem mais do que dão', 'good'] : ['Vocês dão mais do que recebem', 'bad'];
  return { markets, verdict };
}

export const NEAR = 0.25; // acima de 10% e até 25% aparece como "próxima"
// Diferença entre dois valores, de 0 a 1, no mercado em que ela for maior.
export const valueGap = (a, b) => Math.max(...['eu', 'us'].map(k => Math.abs(a[k] - b[k]) / Math.max(a[k], b[k])));
// Sugere o que dar para completar a troca. values: id do item -> valor. Compara nos dois mercados e vale o pior.
// Ordem: marcadas para troca, depois repetidas, depois as de cópia única. Combinações nunca usam cópia única.
export function suggest(items, values, trade, received, given) {
  const goal = { eu: received.eu - given.eu, us: received.us - given.us };
  if (!(goal.eu > 0 && goal.us > 0)) return { singles: [], combos: [] };
  const copies = new Map(); // por carta e idioma
  const cardLang = i => `${i.card_id}|${i.language}`;
  for (const i of items) copies.set(cardLang(i), (copies.get(cardLang(i)) ?? 0) + i.quantity);
  for (const l of trade.give) copies.set(cardLang(l), (copies.get(cardLang(l)) ?? 0) - l.qty);
  const distance = (eu, us) => valueGap(goal, { eu, us });
  const pool = [];
  for (const item of items) {
    const v = values.get(item.id);
    if (!(v?.eu > 0 && v.us > 0) || trade.receive.some(l => l.card_id === item.card_id)) continue;
    const used = trade.give.find(l => same(l, item))?.qty ?? 0;
    const free = item.quantity - used;
    if (free < 1) continue;
    const marked = Math.max(item.trade_qty - used, 0);
    const spare = Math.min(free, copies.get(cardLang(item)) - 1);
    pool.push({ item, v, group: marked ? 0 : spare > 0 ? 1 : 2, room: Math.max(Math.min(marked, free), spare), off: distance(v.eu, v.us) });
  }
  const singles = pool.filter(p => p.off <= NEAR).sort((a, b) => a.group - b.group || a.off - b.off).slice(0, 8);

  // Duas ou três cartas que somam o valor, quando houver sobras.
  const parts = pool.filter(p => p.room > 0 && p.v.eu <= goal.eu * 1.3 && p.v.us <= goal.us * 1.3)
    .sort((a, b) => a.group - b.group || (b.v.eu + b.v.us) - (a.v.eu + a.v.us)).slice(0, 40);
  const combos = [];
  const tryCombo = list => {
    for (const p of list) if (list.filter(x => x === p).length > p.room) return;
    const perCard = new Map(); // versões diferentes da mesma carta também não podem zerar a carta
    for (const p of list) if (p.group) perCard.set(cardLang(p.item), (perCard.get(cardLang(p.item)) ?? 0) + 1);
    for (const [id, n] of perCard) if (n >= copies.get(id)) return;
    const off = distance(list.reduce((t, p) => t + p.v.eu, 0), list.reduce((t, p) => t + p.v.us, 0));
    if (off <= FAIR) combos.push({ list, off, group: Math.max(...list.map(p => p.group)) });
  };
  for (let a = 0; a < parts.length; a++) for (let b = a; b < parts.length; b++) {
    tryCombo([parts[a], parts[b]]);
    for (let c = b; c < parts.length; c++) tryCombo([parts[a], parts[b], parts[c]]);
  }
  combos.sort((a, b) => a.group - b.group || a.list.length - b.list.length || a.off - b.off);
  return { singles, combos: combos.slice(0, 3) };
}

export function tradeView(app) {
  const summary = el('section', { className: 'verdict', ariaLive: 'polite' });
  const effects = el('div');
  const parents = el('div', { role: 'alert' });
  let needsParents = [];
  const ideas = el('div', { className: 'ideas' });
  const lists = { give: el('div'), receive: el('div') };
  let turn = 0;
  let last = null;

  const owned = line => app.items().find(i => same(i, line));
  const changed = () => { keep(); draw(); };

  async function evaluate() {
    const mine = ++turn;
    const all = [...draft.give, ...draft.receive];
    done.disabled = true;
    if (!all.length) {
      last = null;
      needsParents = [];
      parents.replaceChildren();
      ideas.replaceChildren();
      effects.replaceChildren();
      summary.className = 'verdict';
      summary.replaceChildren(el('h2', {}, 'Compare antes de trocar'), el('p', {}, 'Comece pela carta oferecida, em "Vocês recebem". O aplicativo sugere cartas do estoque com valor semelhante.'));
      return;
    }
    if (!last) summary.replaceChildren(el('p', {}, 'Buscando preços...'));
    const [rates, values, checks] = await Promise.all([exchange(), Promise.all(all.map(worth)), Promise.all(all.map(parentCheck))]);
    if (mine !== turn) return;
    needsParents = all.map((l, i) => ({ card: `${l.name} ${l.local_id}`, reason: checks[i] })).filter(x => x.reason);
    const cards = reason => [...new Set(needsParents.filter(x => x.reason === reason).map(x => x.card))].join(', ');
    parents.replaceChildren(needsParents.length ? el('div', { className: 'parents' },
      el('h2', {}, 'Só com autorização dos pais'),
      el('p', {}, 'Esta troca só pode ser feita com a autorização dos pais.'),
      cards('above') ? el('p', {}, `Acima de ${brl(PARENT_LIMIT)}: ${cards('above')}.`) : '',
      cards('unknown') ? el('p', {}, `Valor desconhecido: ${cards('unknown')}.`) : '') : '');
    all.forEach((line, i) => {
      const slot = lists[i < draft.give.length ? 'give' : 'receive'].querySelectorAll('.price')[i < draft.give.length ? i : i - draft.give.length];
      if (slot) slot.textContent = values[i].failed ? 'Preço indisponível' : values[i].none ? 'Sem preço' : range({ low: values[i].low * line.qty, high: values[i].high * line.qty });
    });
    const pack = (lines, from) => sumWorth(lines.map((l, i) => ({ value: values[from + i], qty: l.qty })));
    const give = pack(draft.give, 0), receive = pack(draft.receive, draft.give.length);
    const { markets, verdict } = compare(give, receive);
    last = { give, receive, markets, verdict: verdict[0] };
    const half = !draft.give.length || !draft.receive.length;
    summary.className = 'verdict ' + (half ? '' : verdict[1]);
    summary.replaceChildren(
      el('h2', {}, half ? 'Falta escolher o outro lado' : verdict[0]),
      el('table', {}, el('thead', {}, el('tr', {}, ['Mercado', 'Dão', 'Recebem', 'Diferença'].map(t => el('th', { scope: 'col' }, t)))),
        el('tbody', {}, markets.map(m => el('tr', {}, el('th', { scope: 'row' }, m.label), el('td', {}, brl(m.give)), el('td', {}, brl(m.receive)),
          el('td', {}, el('b', {}, signed(m.diff)), half ? '' : ` (${Math.round(Math.abs(m.pct) * 100)}%)`))))),
      el('p', { className: 'meta' }, `Valores em reais, já com o desconto pelo estado. ${rateText(rates)} O percentual é sobre o lado de maior valor; até 10% conta como equilibrada.`));

    const notes = [];
    const n = k => give[k] + receive[k];
    if (n('unpriced')) notes.push(`${count(n('unpriced'), 'carta sem preço', 'cartas sem preço')}: digite o preço no Brasil para incluir na conta.`);
    if (n('gap')) notes.push(`${count(n('gap'), 'carta tem', 'cartas têm')} preços muito diferentes entre Europa e EUA. Confira no Brasil.`);
    if (n('single')) notes.push(`${count(n('single'), 'carta só tem', 'cartas só têm')} preço em um mercado, usado nos dois.`);
    const brazil = n('local');
    notes.push(brazil ? `${count(brazil, 'carta usa', 'cartas usam')} o preço no Brasil que vocês digitaram.` : 'Nenhuma carta usa preço no Brasil: a conta é só uma referência internacional.');

    if (brazil && brazil < all.reduce((t, l) => t + l.qty, 0)) notes.unshift('Algumas cartas usam preço no Brasil e outras o internacional. Para uma comparação justa, digite o preço no Brasil de todas.');

    const gains = [];
    const now = new Map();
    for (const i of app.items()) now.set(i.card_id, (now.get(i.card_id) ?? 0) + i.quantity);
    const after = new Map(now);
    for (const l of draft.give) after.set(l.card_id, (after.get(l.card_id) ?? 0) - l.qty);
    for (const l of draft.receive) after.set(l.card_id, (after.get(l.card_id) ?? 0) + l.qty);
    const names = new Map(all.map(l => [l.card_id, `${l.name} ${l.local_id}`]));
    const fresh = [...names].filter(([id]) => !(now.get(id) > 0) && after.get(id) > 0).map(x => x[1]);
    const lost = [...names].filter(([id]) => now.get(id) > 0 && after.get(id) <= 0).map(x => x[1]);
    if (fresh.length) gains.push(`Novas na coleção: ${fresh.join(', ')}.`);
    if (lost.length) gains.push(`Vocês ficam sem: ${lost.join(', ')}.`);
    if (!fresh.length && !lost.length) gains.push('Nenhuma carta nova entra e nenhuma deixa a coleção por completo.');
    const short = draft.give.filter(l => (owned(l)?.quantity ?? 0) < l.qty);
    if (short.length) notes.unshift(`O estoque não tem cópias suficientes de: ${short.map(l => l.name).join(', ')}.`);
    effects.replaceChildren(
      el('h3', {}, 'O que muda na coleção'), el('ul', {}, gains.map(t => el('li', {}, t))),
      el('h3', {}, 'Atenção ao preço'), el('ul', {}, notes.map(t => el('li', {}, t))));
    showIdeas(mine, give, receive, brazil);
    done.disabled = half || short.length > 0 || app.offline();
  }

  async function showIdeas(mine, give, receive, brazil) {
    if (!draft.receive.length || !app.items().length) return ideas.replaceChildren();
    const title = el('h3', {}, draft.give.length ? 'Para completar o valor' : 'Cartas do estoque com valor semelhante');
    if (receive.unpriced) return ideas.replaceChildren(title, el('p', { className: 'meta' }, 'Digite o preço no Brasil da carta sem preço para ver sugestões.'));
    if (!ideas.childElementCount) ideas.replaceChildren(title, el('p', { className: 'meta' }, 'Procurando no estoque...'));
    const values = await app.values();
    if (mine !== turn) return;
    const { singles, combos } = suggest(app.items(), values, draft, receive, give);
    const { verdict: [, tone] } = compare(give, receive);
    if (draft.give.length && tone !== 'good') return ideas.replaceChildren();
    const why = p => (p.group === 0 ? 'marcada para troca' : p.group === 1 ? 'repetida' : `cópia única em ${LANGS[p.item.language].toLowerCase()}`);
    const side = list => {
      const eu = sumOf(list, 'eu') - (receive.eu - give.eu), us = sumOf(list, 'us') - (receive.us - give.us);
      return eu > 0 && us > 0 ? ': vocês dariam mais' : eu < 0 && us < 0 ? ': vocês receberiam mais' : '';
    };
    const add = list => () => { for (const p of list) addToTrade('give', p.item); changed(); };
    const button = (list, off, sub) => el('button', { onclick: add(list) },
      el('span', { className: 'thumbs' }, list.map(p => picture(p.item))),
      el('span', {}, el('b', {}, list.map(p => `${p.item.name} ${p.item.local_id}`).join(' + ')),
        el('span', { className: 'meta' }, sub),
        el('span', { className: 'worth' }, range({ low: Math.min(sumOf(list, 'eu'), sumOf(list, 'us')), high: Math.max(sumOf(list, 'eu'), sumOf(list, 'us')) })),
        el('span', { className: 'meta' }, (list.some(p => p.v.high > PARENT_LIMIT) ? 'Pede autorização dos pais. ' : '') + (off <= FAIR ? 'Valor equilibrado' : `Diferença de até ${Math.ceil(off * 100)}%${side(list)}`))));
    ideas.replaceChildren(title,
      singles.length ? el('div', { className: 'found' }, singles.map(p => button([p], p.off, `${p.item.set_name}, ${p.item.condition}, ${why(p)}`))) : '',
      combos.length ? el('div', {}, el('h3', {}, 'Combinações que somam o valor'), el('div', { className: 'found' }, combos.map(c => button(c.list, c.off, c.list.map(why).filter((x, i, a) => a.indexOf(x) === i).join(' e '))))) : '',
      singles.length || combos.length ? '' : el('p', { className: 'meta' }, 'Nenhuma carta do estoque chega a um valor próximo, sozinha ou somada a outras repetidas.'),
      brazil ? el('p', { className: 'meta' }, 'Há preço no Brasil digitado nesta troca. As sugestões sem preço no Brasil usam o internacional e podem distorcer a comparação.') : '');
  }
  const sumOf = (list, k) => list.reduce((t, p) => t + p.v[k], 0);

  function lineView(side, line) {
    const set = (k, v) => {
      const next = { ...line, [k]: v };
      const twin = draft[side].find(x => x !== line && same(x, next));
      if (twin) { twin.qty += line.qty; draft[side].splice(draft[side].indexOf(line), 1); } else line[k] = v;
      changed();
    };
    const pick = (label, map, k) => el('select', { ariaLabel: `${label} de ${line.name}`, onchange: e => set(k, e.target.value) }, options(map, line[k]));
    const max = side === 'give' ? owned(line)?.quantity ?? 0 : 999;
    return el('div', { className: 'line' }, picture(line),
      el('div', {},
        el('div', { className: 'name' }, line.name), el('div', { className: 'meta' }, `${line.set_name}, nº ${line.local_id}`),
        side === 'give'
          ? el('div', { className: 'meta' }, `${LANGS[line.language]}, ${VARIANTS[line.variant]}, ${line.condition}`)
          : el('div', { className: 'picks' }, pick('Idioma', LANGS, 'language'), pick('Acabamento', VARIANTS, 'variant'), pick('Estado', CONDITIONS, 'condition')),
        el('label', { className: 'meta' }, 'Preço no Brasil, por carta (R$)', el('input', {
          type: 'number', inputMode: 'decimal', min: 0, step: 0.01, placeholder: 'opcional', value: line.price_br ?? '',
          onchange: e => { line.price_br = e.target.value === '' || !(Number(e.target.value) >= 0) ? null : Number(e.target.value); changed(); }
        })),
        el('div', { className: 'foot' }, el('b', { className: 'price' }, '...'),
          el('div', { className: 'step' },
            el('button', { ariaLabel: `Tirar uma ${line.name}`, onclick: () => { if (--line.qty < 1) draft[side].splice(draft[side].indexOf(line), 1); changed(); } }, '−'),
            el('span', {}, String(line.qty)),
            el('button', { ariaLabel: `Mais uma ${line.name}`, disabled: line.qty >= max, onclick: () => { line.qty++; changed(); } }, '+')))));
  }

  function finder(side) {
    const found = el('div', { className: 'found' });
    const row = (item, sub, choose) => el('button', { onclick: async e => { e.currentTarget.disabled = true; await choose(); input.value = ''; found.replaceChildren(); changed(); } },
      picture(item), el('span', {}, el('b', {}, item.name), el('span', { className: 'meta' }, sub)));
    let ask = 0;
    const search = async () => {
      const mine = ++ask;
      const text = plain(input.value).trim();
      if (side === 'give') {
        const words = text.split(/\s+/).filter(Boolean);
        const list = app.items()
          .filter(i => !draft.give.some(l => same(l, i)) && words.every(w => plain(`${i.name} ${i.local_id} ${i.set_name}`).includes(w)) && (text || i.trade_qty > 0))
          .sort((a, b) => b.trade_qty - a.trade_qty).slice(0, 12);
        found.replaceChildren(...list.map(i => row(i, `${i.set_name}, nº ${i.local_id}, ${i.language.toUpperCase()}, ${i.condition}, ${i.quantity}×${i.trade_qty ? ', para troca' : ''}`, () => addToTrade('give', i))));
        if (text && !list.length) found.replaceChildren(el('p', { className: 'meta' }, 'Nenhuma carta do estoque com esse nome.'));
        return;
      }
      if (text.length < 2) return found.replaceChildren();
      try {
        const { cards } = await loadCatalog(app.lang());
        if (mine !== ask) return;
        const list = searchCards(cards, input.value, 12);
        found.replaceChildren(...(list.length ? list.map(c => row(c, `${c.setName}, nº ${c.localId}`, () => receiveCard(c, app.lang()))) : [el('p', { className: 'meta' }, 'Nada encontrado no catálogo.')]));
      } catch { found.replaceChildren(el('p', { className: 'meta' }, 'Não foi possível carregar o catálogo.')); }
    };
    const input = el('input', { id: 'find-' + side, type: 'search', placeholder: side === 'give' ? 'Buscar no estoque' : 'Nome e número, ex.: Pikachu 025', ariaLabel: side === 'give' ? 'Buscar carta do estoque para dar' : 'Buscar carta para receber', oninput: search, onfocus: side === 'give' ? search : () => {} });
    return [input, found];
  }

  let sure = false;
  const done = el('button', { className: 'primary', disabled: true, onclick: async () => {
    if (!sure) { sure = true; done.textContent = needsParents.length ? 'Confirmo: meus pais autorizaram' : 'Confirmar: atualizar o estoque'; return; }
    done.disabled = true;
    const ok = await app.save(s => s.trade(draft.give, draft.receive, { verdict: last.verdict, markets: last.markets, parents: needsParents }), 'Troca concluída. Estoque atualizado.');
    if (ok) clearTrade();
    draw();
  } });
  // Descarta só a análise; o estoque não é tocado. Aparece no alto e no fim da tela.
  const quit = () => el('button', { className: 'quit', onclick: () => {
    clearTrade();
    draw();
    app.toast('Troca descartada. O estoque não mudou.');
    scrollTo(0, 0);
  } }, 'Desistir da troca');
  const exits = [quit(), quit()];

  function draw() {
    sure = false;
    done.textContent = 'Concluir troca';
    for (const b of exits) b.hidden = !draft.give.length && !draft.receive.length;
    for (const side of ['give', 'receive']) lists[side].replaceChildren(...draft[side].map(l => lineView(side, l)));
    evaluate();
  }
  draw();
  return [
    parents, summary, exits[0],
    el('div', { className: 'sides' },
      el('section', { id: 'receive' }, el('h2', {}, 'Vocês recebem'), lists.receive, finder('receive'),
        el('button', { style: 'margin-top:10px', onclick: () => { location.hash = 'foto'; } }, 'Identificar por foto')),
      el('section', { id: 'give' }, el('h2', {}, 'Vocês dão'), lists.give, finder('give'), ideas)),
    effects, el('div', { className: 'finish' }, done, exits[1])
  ];
}
