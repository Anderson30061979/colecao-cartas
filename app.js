import { store, isLocal } from './store.js';
import { el, picture, options, total, count, spares, toItem, LANGS, VARIANTS } from './ui.js';
import { listsView } from './lists.js';
import { stockQuery, stockMatch, byLanguage, languageText } from './stock.js';
import { tradeView, addToTrade, receiveCard, clearTrade } from './trade.js';
import { friendsView } from './friends.js';
import { profileView } from './profile.js';
import { approveView, isPending } from './approve.js';
import { toWest, toJapan } from './japan30.js';
import { loadCatalog, searchCards, cardDetails, guessVariant, referencePrices, plain } from './catalog.js';
import { CONDITIONS, CHECKS, FACTORS, worst, exchange, estimate, range, rateText, brl, signed, sumWorth, worthAll } from './value.js';

const $ = id => document.getElementById(id);
let items = [];
let byCard = new Map();
let offline = false;
let values = new Map(); // id do item -> valor estimado
const ui = { text: '', set: '', only: '', owned: '', lang: 'pt', find: '', openSet: '', photoSet: '', rich: false };

let toastTimer;
function toast(text) {
  const box = $('toast');
  box.replaceChildren(el('p', {}, text));
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover(); // fica acima da janela da carta
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.hidePopover(), 4000);
}

async function refresh() {
  const res = await store.list();
  items = res.items;
  offline = res.offline;
  values = new Map();
  byCard = new Map();
  for (const it of items) byCard.set(it.card_id, [...(byCard.get(it.card_id) ?? []), it]);
  const text = isLocal ? 'Modo de teste: as cartas ficam gravadas só neste aparelho.' : offline ? 'Sem conexão: esta é a última cópia do estoque, só para consulta.' : '';
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

// Toda alteração passa por aqui, uma de cada vez.
let queue = Promise.resolve();
function save(action, done) {
  const run = queue.then(async () => {
    try {
      await action(store);
      await refresh();
      if (done) toast(done);
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  });
  queue = run;
  return run;
}

async function addOne(card) {
  const details = await cardDetails(card.id, card.catalog).catch(() => null);
  return save(() => store.change(toItem(card, ui.lang, guessVariant(details)), 1));
}

// Passa uma cópia para outra identificação (idioma ou carta japonesa). Nunca perde cópias: soma antes de retirar.
function moveOne(it, changes) {
  const target = { ...it, ...changes };
  const twin = list => list.find(i => ['card_id', 'language', 'variant', 'condition'].every(k => i[k] === target[k]));
  const there = twin(items);
  return save(async () => {
    // única cópia: muda a linha inteira e mantém preço, observações e "para troca"
    if (it.quantity === 1 && !there && !changes.card_id) return store.update(it.id, changes);
    await store.change(target, 1);
    if (it.quantity === 1 && (it.notes || it.price_br != null || it.trade_qty)) { // a linha antiga vai sumir: leva o que foi digitado
      const row = twin((await store.list()).items);
      await store.update(row.id, { notes: row.notes || it.notes, price_br: row.price_br ?? it.price_br, trade_qty: Math.min(row.quantity, row.trade_qty + it.trade_qty) });
    }
    try { await store.change(it, -1); } catch (e) { await store.change(target, -1).catch(() => {}); throw e; }
  }, `1 cópia passou para ${LANGS[target.language].toLowerCase()}.`);
}

// Cartas do catálogo por código, para a consulta entender "132/128" e nomes em outro idioma.
let known = null;
async function loadKnown() {
  const ja = items.some(i => i.catalog === 'ja');
  const parts = await Promise.all([loadCatalog('pt'), ja ? loadCatalog('ja') : null].map(p => p?.catch?.(() => null) ?? p));
  known = new Map(parts.filter(Boolean).flatMap(p => p.cards).map(c => [c.id, c]));
}

/* ---------- Coleção ---------- */
function collectionView() {
  const sets = [...new Map(items.map(i => [i.set_id, i.set_name]))].sort((a, b) => a[1].localeCompare(b[1], 'pt'));
  if (!sets.some(s => s[0] === ui.set)) ui.set = '';
  const results = el('div'), answer = el('p', { className: 'answer', role: 'status' }), overview = el('div');
  const draw = () => {
    const query = stockQuery(ui.text);
    const language = query.language || ui.owned;
    overview.hidden = Boolean(ui.text.trim()); // na consulta, a resposta vem primeiro
    const cards = [...byCard.values()].map(list => (language ? list.filter(i => i.language === language) : list)).filter(list =>
      list.length && stockMatch(list, query, known) && (!ui.set || list[0].set_id === ui.set) &&
        (ui.only !== 'dup' || spares(list).length) && (ui.only !== 'trade' || total(list, 'trade_qty') > 0)
    ).sort((a, b) => (ui.rich ? cardValue(b) - cardValue(a) : 0) || a[0].set_name.localeCompare(b[0].set_name, 'pt') || a[0].local_id.localeCompare(b[0].local_id, 'pt', { numeric: true }));
    results.replaceChildren(cards.length
      ? el('div', { className: 'grid' }, cards.map(ownedCard))
      : el('div', { className: 'empty' }, el('p', {}, ui.text.trim() ? 'Nenhuma carta do estoque com esta busca e estes filtros.' : 'Nenhuma carta com esses filtros.'),
        ui.text.trim() ? el('button', { onclick: () => { ui.find = [...query.words, ...query.numbers.map(n => n.word)].join(' '); if (query.language) ui.lang = query.language; location.hash = 'adicionar'; } }, 'Procurar no catálogo') : ''));
    const found = cards.flat();
    answer.textContent = cards.length && (ui.text.trim() || language) ? `${count(total(found), 'cópia', 'cópias')}: ${languageText(found)}.` : '';
    answer.hidden = !answer.textContent;
  };
  if (!items.length) {
    return [el('div', { className: 'empty' }, el('h2', {}, 'Nenhuma carta ainda'),
      el('p', {}, 'Abra uma coleção e toque no + de cada carta que vocês têm.'),
      el('button', { className: 'primary', onclick: () => { location.hash = 'adicionar'; } }, 'Adicionar cartas'))];
  }
  const chip = (value, text) => el('button', { 'aria-pressed': String(ui.only === value), onclick: () => { ui.only = ui.only === value ? '' : value; render(); } }, text);
  const speak = ([k, v]) => el('button', { 'aria-pressed': String(ui.owned === k), onclick: () => { ui.owned = ui.owned === k ? '' : k; render(); } }, v);
  draw();
  if (!known) loadKnown().then(() => { if (results.isConnected) draw(); });
  const money = el('section', { className: 'money' });
  showTotal(money, draw);
  overview.append(
    money,
    el('div', { className: 'totals' },
      el('div', {}, el('b', {}, total(items).toLocaleString('pt-BR')), el('span', {}, 'cartas')),
      el('div', {}, el('b', {}, byCard.size.toLocaleString('pt-BR')), el('span', {}, 'diferentes')),
      el('div', {}, el('b', {}, total(items, 'trade_qty').toLocaleString('pt-BR')), el('span', {}, 'para troca'))));
  return [
    el('div', { className: 'bar stock' },
      el('input', { id: 'filter', type: 'search', placeholder: 'Temos esta carta? Ex.: 132/128 ou Articuno', ariaLabel: 'Consultar o estoque por nome ou número', value: ui.text, oninput: e => { ui.text = e.target.value; draw(); } }),
      el('select', { ariaLabel: 'Coleção', onchange: e => { ui.set = e.target.value; draw(); } }, el('option', { value: '' }, 'Todas as coleções'), sets.map(([id, n]) => el('option', { value: id, selected: id === ui.set }, n))),
      el('div', { className: 'chips' }, Object.entries(LANGS).map(speak), chip('dup', 'Repetidas'), chip('trade', 'Para troca'),
        el('button', { 'aria-pressed': String(ui.rich), onclick: () => { ui.rich = !ui.rich; render(); } }, 'Mais valiosas'))),
    answer, overview, results
  ];
}

const cardValue = list => list.reduce((n, i) => { const v = values.get(i.id); return n + (v?.eu != null ? (v.eu + v.us) / 2 * i.quantity : 0); }, 0);
async function allValues() {
  while (values.size !== items.length) {
    const list = items;
    const got = await worthAll(list);
    if (list === items) values = got; // se o estoque mudou no meio, refaz
  }
  return values;
}
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const dayText = d => d.split('-').reverse().join('/');

async function showTotal(box, redraw) {
  const list = items;
  box.replaceChildren(el('p', {}, 'Calculando o valor da coleção...'));
  if (values.size !== list.length) {
    const got = await worthAll(list, n => { if (box.isConnected && n % 10 === 0) box.replaceChildren(el('p', {}, `Calculando o valor da coleção: ${n} de ${list.length}`)); });
    if (list !== items) return; // o estoque mudou durante o cálculo; a tela nova já refaz a conta
    values = got;
    redraw();
  }
  const rates = await exchange();
  const sum = sumWorth(list.map(i => ({ value: values.get(i.id), qty: i.quantity })));
  const notes = [
    sum.failed ? `${count(sum.failed, 'carta não pôde', 'cartas não puderam')} ser consultada${sum.failed > 1 ? 's' : ''} agora.` : '',
    sum.unpriced > sum.failed ? `${count(sum.unpriced - sum.failed, 'carta sem preço ficou', 'cartas sem preço ficaram')} fora da conta.` : '',
    sum.local ? `${count(sum.local, 'carta usa', 'cartas usam')} o preço no Brasil digitado.` : ''
  ].filter(Boolean).join(' ');
  const change = el('p', { className: 'meta' });
  box.replaceChildren(
    el('h2', {}, 'Valor estimado da coleção'),
    el('div', { className: 'markets' }, [['Pela Europa', sum.eu], ['Pelos EUA', sum.us]].map(([t, v]) => el('div', {}, el('b', {}, brl(v)), el('span', {}, t)))),
    el('p', { className: 'meta' }, `Em reais, já com o desconto pelo estado. ${notes}`), el('p', { className: 'meta' }, rateText(rates)), change);
  if (offline) return;
  try {
    const day = today();
    if (!sum.failed && !rates.stale) {
      const prices = new Map(); // um preço por carta e acabamento, com o câmbio do dia
      for (const i of list) { const raw = values.get(i.id).raw; if (raw) prices.set(i.card_id + i.variant, { day, card_id: i.card_id, variant: i.variant, ...raw }); }
      const cents = n => Math.round(n * 100) / 100;
      await store.saveValues({ day, eu: cents(sum.eu), us: cents(sum.us), copies: total(list), unpriced: sum.unpriced }, [...prices.values()]);
    }
    const past = (await store.history()).filter(h => h.day < day);
    if (!past.length) { change.textContent = 'O histórico começa hoje: nos próximos dias, a variação aparece aqui.'; return; }
    const limit = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const ref = past.findLast(h => h.day <= limit) ?? past[0];
    change.textContent = `Desde ${dayText(ref.day)}: ${signed(sum.eu - ref.eu)} pela Europa e ${signed(sum.us - ref.us)} pelos EUA, com ${count(ref.copies, 'carta', 'cartas')} na época e ${total(list)} agora.`;
  } catch (e) { change.textContent = e.message; }
}

function ownedCard(list) {
  const c = list[0];
  const trade = total(list, 'trade_qty');
  return el('div', { className: 'item' },
    el('button', { className: 'face', onclick: () => openCard(fromItem(c)) },
      picture(c), el('span', { className: 'qty' }, `${total(list)}×`),
      el('div', { className: 'name' }, c.name),
      el('div', { className: 'meta' }, `${c.set_name}, nº ${c.local_id}`),
      el('div', { className: 'langs' }, byLanguage(list).map(([k, n]) => el('b', {}, `${k.toUpperCase()} ${n}`))),
      trade ? el('div', { className: 'meta' }, `${trade} para troca`) : '',
      list.every(i => values.has(i.id)) && cardValue(list) ? el('div', { className: 'worth' }, range(sumRange(list))) : ''));
}
function sumRange(list) {
  const s = sumWorth(list.map(i => ({ value: values.get(i.id), qty: i.quantity })));
  return { low: Math.min(s.eu, s.us), high: Math.max(s.eu, s.us) };
}
const fromItem = i => ({ id: i.card_id, catalog: i.catalog, name: i.name, setId: i.set_id, setName: i.set_name, localId: i.local_id, image: i.image });

/* ---------- Adicionar ---------- */
function addView() {
  const body = el('div', {}, el('p', { className: 'empty' }, 'Carregando o catálogo de cartas...'));
  const lang = ui.lang;
  let data;
  const draw = () => {
    if (!data) return;
    const open = data.sets.find(s => s.id === ui.openSet);
    const text = plain(ui.find).trim();
    if (open) return body.replaceChildren(...setView(open));
    if (!text) return body.replaceChildren(setList(shelf(data)));
    const sets = shelf(data).filter(s => s.key.includes(text));
    const cards = searchCards(data.cards, ui.find);
    body.replaceChildren(
      sets.length ? el('div', {}, el('h3', {}, 'Coleções'), setList(sets)) : '',
      cards.length ? el('div', {}, el('h3', {}, cards.length === 60 ? 'Cartas (60 primeiras)' : 'Cartas'), el('div', { className: 'grid' }, cards.map(c => pickCard(c, true)))) : '',
      sets.length || cards.length ? '' : el('p', { className: 'empty' }, 'Nada encontrado. Tente só o nome do Pokémon, ou o nome e o número, como "Pikachu 025".'));
  };
  loadCatalog(lang).then(d => { data = d; if (ui.lang === lang) draw(); }).catch(() => body.replaceChildren(
    el('div', { className: 'empty' }, el('p', {}, 'Não foi possível carregar o catálogo. Verifique a conexão.'), el('button', { onclick: render }, 'Tentar de novo'))));
  const langChip = ([k, v]) => el('button', { 'aria-pressed': String(ui.lang === k), onclick: () => { ui.lang = k; ui.openSet = ''; render(); } }, v);
  return [
    ui.openSet ? '' : el('div', { className: 'bar' },
      el('input', { id: 'find', type: 'search', placeholder: 'Nome, número ou coleção', ariaLabel: 'Buscar no catálogo', value: ui.find, oninput: e => { ui.find = e.target.value; draw(); } }),
      el('div', { className: 'chips', role: 'group', ariaLabel: 'Idioma impresso na carta' }, el('span', { className: 'meta' }, 'Idioma impresso na carta:'), Object.entries(LANGS).map(langChip))),
    body
  ];
}

// Junta à lista o atalho para as promocionais japonesas, logo depois das ocidentais.
const shelf = ({ sets, shortcut }) => (shortcut ? sets.flatMap(s => (s.id === shortcut.after ? [s, shortcut.set] : [s])) : sets);
const setList = sets => el('div', { className: 'sets' }, sets.map(s => {
  const have = s.cards.filter(c => byCard.has(c.id)).length;
  return el('button', { onclick: () => { if (s.lang) ui.lang = s.lang; ui.openSet = s.id; render(); scrollTo(0, 0); } },
    el('b', {}, s.name), el('span', { className: 'meta' }, `${have} de ${s.cards.length}${s.lang ? ', em japonês' : ''}`),
    have ? el('progress', { max: s.cards.length, value: have, ariaLabel: `${have} de ${s.cards.length}` }) : null);
}));

function setView(s) {
  const have = s.cards.filter(c => byCard.has(c.id)).length;
  const english = ui.lang === 'pt' && s.cards.some(c => c.catalog === 'en');
  return [
    el('div', { className: 'head' },
      el('button', { onclick: () => { ui.openSet = ''; render(); } }, 'Voltar'),
      el('div', {}, el('h2', {}, s.name), el('p', { className: 'meta', id: 'progress' }, `${have} de ${s.cards.length} cartas, em ${LANGS[ui.lang].toLowerCase()}`))),
    english ? el('p', { className: 'meta', style: 'margin-bottom:12px' }, 'Parte desta coleção só tem nome e imagem em inglês no catálogo. O idioma gravado continua sendo português.') : '',
    el('div', { className: 'grid' }, s.cards.map(c => pickCard(c)))
  ];
}

function pickCard(c, showSet) {
  const box = el('div', { className: 'item' });
  const draw = () => {
    const list = byCard.get(c.id) ?? [];
    const here = list.filter(i => i.language === ui.lang); // o + e o − valem para o idioma escolhido no alto
    const others = list.filter(i => i.language !== ui.lang);
    const n = total(here);
    const minus = () => here.length === 1 ? act(() => save(() => store.change(here[0], -1))) : openCard(c, draw);
    const act = async fn => {
      box.querySelectorAll('.step button').forEach(b => { b.disabled = true; });
      await fn();
      draw();
      updateProgress();
    };
    box.className = 'item' + (list.length || showSet ? '' : ' none');
    box.replaceChildren(
      el('button', { className: 'face', onclick: () => openCard(c, draw) }, picture(c),
        el('div', { className: 'name' }, c.name),
        el('div', { className: 'meta' }, showSet ? `${c.setName}, nº ${c.localId}` : `nº ${c.localId}`)),
      others.length ? el('div', { className: 'langs' }, el('b', {}, `Também ${languageText(others)}`)) : '',
      el('div', { className: 'step' },
        el('button', { ariaLabel: `Retirar ${c.name} ${c.localId} em ${LANGS[ui.lang].toLowerCase()}`, disabled: !n || offline, onclick: minus }, '−'),
        el('span', {}, `${n} ${ui.lang.toUpperCase()}`),
        el('button', { ariaLabel: `Adicionar ${c.name} ${c.localId} em ${LANGS[ui.lang].toLowerCase()}`, disabled: offline, onclick: () => act(() => addOne(c)) }, '+')));
  };
  draw();
  return box;
}
async function updateProgress() {
  if (!$('progress')) return;
  const s = (await loadCatalog(ui.lang)).sets.find(x => x.id === ui.openSet);
  if (s && $('progress')) $('progress').textContent = `${s.cards.filter(c => byCard.has(c.id)).length} de ${s.cards.length} cartas, em ${LANGS[ui.lang].toLowerCase()}`;
}

/* ---------- Detalhe da carta ---------- */
const dialog = $('card');
let afterClose = null;
dialog.addEventListener('close', () => { const fn = afterClose; afterClose = null; if (fn) { fn(); updateProgress(); } else render(); });
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

function openCard(c, onClose) {
  afterClose = onClose ?? null;
  const prices = el('div', { className: 'prices' }, el('p', { className: 'meta' }, 'Buscando preços...'));
  const versions = el('div'), tongues = el('div', { className: 'tongues' }), twin = el('div');
  let details = null, rates = null, japan = null;
  const draw = () => {
    const list = byCard.get(c.id) ?? [];
    tongues.replaceChildren(...languageRows(c, list, () => details, draw));
    versions.replaceChildren(...list.map(it => versionForm(it, draw, details, rates, japan)));
  };
  showTwin(c, twin, card => { japan = card; if (byCard.get(c.id)?.some(i => i.language === 'ja')) draw(); });
  draw();
  dialog.replaceChildren(
    el('button', { className: 'close', onclick: () => dialog.close() }, 'Fechar'),
    el('div', { className: 'top' }, picture(c, 'high'),
      el('div', {}, el('h2', {}, c.name), el('p', { className: 'meta' }, `${c.setName}, nº ${c.localId}`))),
    prices,
    el('h3', {}, 'Quantas vocês têm'), tongues, twin,
    el('h3', {}, 'Detalhes de cada versão'), versions,
    el('button', {
      className: 'primary', style: 'margin-top:12px;width:100%', disabled: offline,
      onclick: async e => {
        e.target.disabled = true;
        const language = byCard.get(c.id)?.[0]?.language ?? (/adicionar|foto/.test(location.hash) ? ui.lang : c.catalog);
        const used = byCard.get(c.id) ?? [];
        const first = guessVariant(details);
        // próxima combinação livre, para "outra versão" abrir uma linha nova
        const free = Object.keys(CONDITIONS).filter(k => k !== 'M').concat('M').flatMap(k => [first, ...Object.keys(VARIANTS).filter(v => v !== first)].map(v => [v, k]))
          .find(([v, k]) => !used.some(u => u.language === language && u.variant === v && u.condition === k));
        if (free) await save(() => store.change(toItem(c, language, free[0], free[1]), 1), 'Carta adicionada. Confira idioma, acabamento e conservação.');
        e.target.disabled = false;
        draw();
      }
    }, byCard.has(c.id) ? 'Adicionar outro acabamento ou conservação' : 'Adicionar ao estoque'),
    el('button', { style: 'margin-top:8px;width:100%', onclick: async () => {
      await receiveCard(c, /adicionar|foto/.test(location.hash) ? ui.lang : byCard.get(c.id)?.[0]?.language ?? c.catalog);
      dialog.close();
      location.hash = 'troca';
    } }, 'Receber esta carta em uma troca'));
  if (!dialog.open) dialog.showModal(); // já aberta quando se passa da carta ocidental para a japonesa
  dialog.scrollTop = 0;
  Promise.all([cardDetails(c.id, c.catalog), exchange()]).then(([d, r]) => {
    details = d;
    rates = r;
    versions.querySelectorAll('form').forEach(f => f.showValue(details, rates));
    const list = referencePrices(d);
    const date = list[0]?.date ? new Date(list[0].date).toLocaleDateString('pt-BR') : '';
    const lowest = c => Math.min(...list.filter(p => p.currency === c).map(p => p.value * r[c]));
    const cheapGap = lowest('EUR') < 1 && lowest('USD') < Infinity && lowest('USD') > 1.5 * lowest('EUR');
    const money = p => p.value.toLocaleString('pt-BR', { style: 'currency', currency: p.currency });
    prices.replaceChildren(...(list.length ? [
      ...list.map(p => el('div', {}, el('span', {}, p.market, el('span', { className: 'meta' }, `Original: ${money(p)}`)), el('b', {}, brl(p.value * r[p.currency])))),
      el('p', { className: 'meta' }, `${rateText(r)} Preços de ${date}, para carta em bom estado, sem considerar o idioma.`),
      cheapGap ? el('p', { className: 'meta' }, 'Em cartas baratas como esta, o preço dos EUA costuma ficar bem acima do europeu.') : ''
    ] : [el('p', { className: 'meta' }, 'Sem preço de referência para esta carta.')]));
  }).catch(() => prices.replaceChildren(el('p', { className: 'meta' }, 'Não foi possível buscar os preços.')));
}

// Uma linha por idioma, com − e +. A carta japonesa tem outro código, por isso não aparece junto das ocidentais.
function languageRows(c, list, details, redraw) {
  const shown = Object.keys(LANGS).filter(k => (c.catalog === 'ja' ? k === 'ja' : k !== 'ja') || list.some(i => i.language === k));
  return shown.map(k => {
    const rows = list.filter(i => i.language === k);
    const act = change => async e => {
      e.currentTarget.closest('.tongues').querySelectorAll('button').forEach(b => { b.disabled = true; });
      await save(change);
      redraw();
    };
    const many = () => toast('Há mais de uma versão neste idioma. Ajuste a quantidade da versão certa, abaixo.');
    const step = delta => (rows.length > 1 ? many : act(() => store.change(rows[0] ?? toItem(c, k, guessVariant(details())), delta)));
    return el('div', { className: 'tongue' }, el('b', {}, LANGS[k]),
      el('div', { className: 'step' },
        el('button', { ariaLabel: `Retirar uma em ${LANGS[k].toLowerCase()}`, disabled: !rows.length || offline, onclick: step(-1) }, '−'),
        el('span', {}, String(total(rows))),
        el('button', { ariaLabel: `Adicionar uma em ${LANGS[k].toLowerCase()}`, disabled: offline, onclick: step(1) }, '+')));
  });
}

// Nas cartas de 30 anos, mostra o número da mesma arte do outro lado: 132/128 aqui é 107/103 no Japão.
async function showTwin(c, box, found) {
  const id = c.catalog === 'ja' ? toWest.get(c.id) : toJapan.get(c.id);
  if (!id) return;
  try {
    const card = (await loadCatalog(c.catalog === 'ja' ? 'pt' : 'ja')).cards.find(x => x.id === id);
    if (!card) return;
    const number = `${card.localId}${card.official && /^\d+$/.test(card.localId) ? '/' + String(card.official).padStart(3, '0') : ''}`;
    const have = total(byCard.get(id) ?? []);
    box.replaceChildren(el('p', { className: 'meta' }, `A mesma arte ${c.catalog === 'ja' ? 'em português e inglês' : 'em japonês'} é a nº ${number}. ${have ? `Vocês têm ${have}.` : 'Vocês não têm.'}${c.catalog === 'ja' && /\/pt\//.test(c.image ?? '') ? ' A imagem mostrada é da versão em português.' : ''}`),
      el('button', { onclick: () => openCard(card, afterClose) }, c.catalog === 'ja' ? 'Ver a carta ocidental' : 'Ver a carta japonesa'));
    if (card.catalog === 'ja') found(card);
  } catch { /* sem catálogo: segue sem a comparação */ }
}

function versionForm(it, redraw, details, rates, japan) {
  const field = (text, control, wide) => el('label', { className: wide ? 'wide' : '' }, text, control);
  const variant = el('select', {}, options(VARIANTS, it.variant));
  const condition = el('select', {}, options(CONDITIONS, it.condition));
  const quantity = el('input', { type: 'number', inputMode: 'numeric', min: 1, max: 9999, step: 1, required: true, value: it.quantity });
  const trade = el('input', { type: 'number', inputMode: 'numeric', min: 0, max: it.quantity, step: 1, required: true, value: it.trade_qty });
  quantity.addEventListener('input', () => { trade.max = quantity.value; });
  const notes = el('textarea', { rows: 1, maxLength: 1000, value: it.notes });
  const priceBr = el('input', { type: 'number', inputMode: 'decimal', min: 0, max: 99999999, step: 0.01, placeholder: 'opcional', value: it.price_br ?? '' });
  const value = el('p', { className: 'wide value' });
  const showValue = (d, r) => {
    details = d; rates = r;
    const v = estimate(details, rates, { variant: variant.value, condition: condition.value, price_br: priceBr.value === '' ? null : Number(priceBr.value) });
    value.replaceChildren(...(v ? [
      el('b', {}, range(v)),
      el('span', { className: 'meta' }, v.local ? ' por carta, preço no Brasil informado por vocês'
        : ` por carta, estimado com ${Math.round(FACTORS[condition.value] * 100)}% do preço internacional pelo estado`),
      v.gap ? el('span', { className: 'warn' }, 'Os mercados divergem muito. Confira o preço no Brasil antes de trocar.') : ''
    ] : [el('span', { className: 'meta' }, 'Sem estimativa de valor.')]));
  };
  for (const f of [variant, condition, priceBr]) f.addEventListener('input', () => showValue(details, rates));
  const guide = conditionGuide(k => { condition.value = k; showValue(details, rates); });
  showValue(details, rates);
  const move = (text, changes) => el('button', { type: 'button', disabled: offline, onclick: async e => { e.currentTarget.disabled = true; await moveOne(it, changes); redraw(); } }, text);
  const moves = it.catalog === 'ja' ? [] : ['pt', 'en'].filter(k => k !== it.language).map(k => move(`1 para ${LANGS[k].toLowerCase()}`, { language: k }));
  // cadastrada como japonesa no código ocidental: oferece o código japonês certo
  if (it.language === 'ja' && it.catalog !== 'ja' && japan) moves.push(move(`1 para a carta japonesa nº ${japan.localId}`, toItem(japan, 'ja', it.variant, it.condition)));
  let sure = false;
  const form = el('form', {
    className: 'version',
    onsubmit: async e => {
      e.preventDefault();
      const ok = await save(() => store.update(it.id, {
        variant: variant.value, condition: condition.value,
        quantity: Number(quantity.value), trade_qty: Number(trade.value), price_br: priceBr.value === '' ? null : Number(priceBr.value), notes: notes.value.trim()
      }), 'Alterações salvas.');
      if (ok) redraw();
    }
  },
  el('p', { className: 'wide' }, el('b', {}, `${LANGS[it.language]}: ${count(it.quantity, 'cópia', 'cópias')}`)),
  moves.length ? el('div', { className: 'wide chips' }, el('span', { className: 'meta' }, 'Idioma errado? Passe uma cópia por vez:'), moves) : '',
  field('Acabamento', variant), field('Conservação', condition), field('Quantidade', quantity),
  field('Para troca', trade), field('Preço no Brasil (R$)', priceBr), value, guide, field('Observações', notes, true),
  el('div', { className: 'actions wide' },
    el('button', {
      type: 'button', className: 'danger', disabled: offline,
      onclick: async e => {
        if (!sure) { sure = true; e.target.textContent = 'Confirmar exclusão'; return; }
        if (await save(() => store.remove(it.id), 'Versão excluída do estoque.')) redraw();
      }
    }, 'Excluir'),
    el('button', { type: 'button', onclick: () => { addToTrade('give', it); dialog.close(); location.hash = 'troca'; } }, 'Dar em troca'),
    el('button', { className: 'primary', disabled: offline }, 'Salvar')));
  form.showValue = showValue;
  return form;
}

function conditionGuide(apply) {
  const answers = CHECKS.map(() => null);
  const result = el('p', { className: 'meta' }, 'Responda às quatro perguntas, com a carta sob boa luz.');
  return el('details', { className: 'wide guide' }, el('summary', {}, 'Definir o estado passo a passo'),
    CHECKS.map(([title, choices], q) => el('label', {}, title,
      el('select', { onchange: e => {
        answers[q] = e.target.value || null;
        if (answers.includes(null)) return;
        const k = worst(answers);
        result.textContent = `Estado sugerido: ${CONDITIONS[k]}. Toque em Salvar para gravar.`;
        apply(k);
      } }, el('option', { value: '' }, 'Escolha'), choices.map(([k, text]) => el('option', { value: k }, text))))),
    result);
}

/* ---------- Foto ---------- */
// Acrescenta o valor estimado (carta em bom estado) a um resultado da foto.
function withValue(c, box) {
  const line = el('div', { className: 'worth' }, '...');
  Promise.all([cardDetails(c.id, c.catalog), exchange()]).then(([d, rates]) => {
    const v = estimate(d, rates, { variant: guessVariant(d), condition: 'NM' });
    line.textContent = v ? range(v) : 'Sem preço';
  }).catch(() => { line.textContent = 'Valor indisponível'; });
  return el('div', { className: 'item' }, box, line);
}

let stream = null;
let shot = 0;
function stopCamera() { shot++; stream?.getTracks().forEach(t => t.stop()); stream = null; }

function photoView() {
  const video = el('video', { muted: true, autoplay: true, playsInline: true });
  video.setAttribute('playsinline', '');
  const guide = el('div', { className: 'frame' });
  const cam = el('div', { className: 'camera' }, video, guide);
  const status = el('p', { className: 'meta', role: 'status' });
  const results = el('div');
  const setPick = el('select', { ariaLabel: 'Coleção da carta', onchange: e => { ui.photoSet = e.target.value; } }, el('option', { value: '' }, 'Coleção: não sei'));
  loadCatalog(ui.lang).then(d => setPick.append(...d.sets.map(s => el('option', { value: s.id, selected: s.id === ui.photoSet }, s.name)))).catch(() => {});

  const find = async (photo, frame) => {
    const mine = ++shot;
    snap.disabled = true;
    results.replaceChildren();
    status.textContent = 'Lendo a carta... A primeira vez demora mais, porque baixa o leitor.';
    try {
      const { identify, printedLanguage } = await import('./photo.js');
      const found = await identify(photo, ui.lang, { setId: ui.photoSet, frame });
      if (mine !== shot) return;
      status.textContent = found.cards.length ? 'Valores para carta em bom estado. Toque na carta certa para definir o estado e guardar.' : 'Não consegui reconhecer. Aproxime, evite reflexo ou escolha a coleção acima.';
      const hint = el('div');
      results.replaceChildren(hint,
        found.cards.length ? el('div', { className: 'grid' }, found.cards.map(c => withValue(c, pickCard(c, true)))) : '',
        el('button', { style: 'margin-top:16px', onclick: () => { location.hash = 'adicionar'; } }, 'Procurar pelo nome'));
      results.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      // As versões em português e em inglês têm o mesmo número: confere o texto e avisa antes de guardar no idioma errado.
      const printed = found.cards.length && ui.lang !== 'ja' ? await printedLanguage(photo, frame) : null;
      if (mine === shot && printed && printed !== ui.lang) {
        hint.replaceChildren(el('div', { className: 'warn' }, `O texto parece estar em ${LANGS[printed].toLowerCase()}, mas o idioma escolhido é ${LANGS[ui.lang].toLowerCase()}. `,
          el('button', { onclick: () => { ui.lang = printed; ui.photoSet = ''; langs(); find(photo, frame); } }, `Usar ${LANGS[printed].toLowerCase()}`)));
      }
    } catch {
      if (mine === shot) status.textContent = 'Não foi possível ler a carta. Verifique a conexão e tente de novo.';
    } finally { snap.disabled = !stream; }
  };
  // Recorta a moldura com uma folga em volta, para achar o texto mesmo com a carta fora do lugar.
  const crop = (source, sw, sh, x, y, w, h, margin) => {
    const x0 = Math.max(0, x - w * margin), y0 = Math.max(0, y - h * margin);
    const x1 = Math.min(sw, x + w * (1 + margin)), y1 = Math.min(sh, y + h * (1 + margin));
    const c = el('canvas', { width: Math.min(1300, Math.round(x1 - x0)) });
    c.height = Math.round(c.width * (y1 - y0) / (x1 - x0));
    c.getContext('2d').drawImage(source, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
    find(c, { x: (x - x0) / (x1 - x0), y: (y - y0) / (y1 - y0), w: w / (x1 - x0), h: h / (y1 - y0) });
  };
  const snap = el('button', { className: 'primary', disabled: true, onclick: () => {
    // a imagem preenche a área (object-fit: cover): converte a moldura da tela para pontos do vídeo
    const v = video.getBoundingClientRect(), f = guide.getBoundingClientRect();
    const k = Math.max(v.width / video.videoWidth, v.height / video.videoHeight);
    const x0 = (video.videoWidth - v.width / k) / 2, y0 = (video.videoHeight - v.height / k) / 2;
    crop(video, video.videoWidth, video.videoHeight, x0 + (f.left - v.left) / k, y0 + (f.top - v.top) / k, f.width / k, f.height / k, 0.06);
  } }, 'Fotografar');
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const img = await createImageBitmap(f);
      const w = Math.min(img.width, img.height * 63 / 88), h = w * 88 / 63;
      crop(img, img.width, img.height, (img.width - w) / 2, (img.height - h) / 2, w, h, 1);
    } catch { status.textContent = 'Não foi possível abrir esta imagem.'; }
  } });
  const chips = el('div', { className: 'chips', role: 'group', ariaLabel: 'Idioma impresso na carta' });
  const langs = () => chips.replaceChildren(el('span', { className: 'meta' }, 'Idioma impresso na carta:'),
    ...Object.entries(LANGS).map(([k, v]) => el('button', { 'aria-pressed': String(ui.lang === k), onclick: () => { ui.lang = k; ui.photoSet = ''; render(); } }, v)));
  langs();
  const asked = shot;
  (navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1440 } } }) ?? Promise.reject())
    .then(s => {
      if (asked !== shot || !cam.isConnected) return s.getTracks().forEach(t => t.stop());
      stream = s;
      video.srcObject = s;
      video.play().catch(() => {});
      snap.disabled = false;
      status.textContent = 'Encaixe a carta na moldura, reta e sem reflexo.';
    })
    .catch(() => { if (asked !== shot) return; cam.hidden = true; status.textContent = 'Câmera indisponível. Escolha uma foto em que a carta ocupe toda a imagem.'; });
  return [
    el('div', { className: 'bar' }, setPick, chips),
    cam, el('div', { className: 'shoot' }, snap, el('button', { onclick: () => file.click() }, 'Escolher foto'), file),
    status, results
  ];
}

/* ---------- Navegação e acesso ---------- */
function render() {
  stopCamera();
  const page = { '#aprovar': admin && !offline ? () => approveView({ store, toast, pending: showPending }) : null, '#amigos': () => friendsView({ store, local: isLocal, offline: () => offline, byCard: () => byCard, toast }), '#listas': () => listsView({ byCard: () => byCard, toast }), '#adicionar': addView, '#foto': photoView, '#troca': () => tradeView({ items: () => items, offline: () => offline, lang: () => ui.lang, save, values: allValues, toast }) }[location.hash];
  $('view').replaceChildren(...(page ?? collectionView)().filter(Boolean));
  for (const a of $('tabs').children) {
    if (a.hash === (page ? location.hash : '#colecao')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

// A aba Aprovar só aparece para o administrador. Esconder é conveniência: quem protege é o banco.
let admin = false;
function showPending(n) { $('approve').textContent = n ? `Aprovar (${n})` : 'Aprovar'; }
async function checkAdmin(me) {
  if (isLocal || offline) return;
  try {
    const was = admin;
    admin = Boolean(me?.admin);
    $('approve').hidden = !admin;
    if (admin) showPending((await store.people()).filter(isPending).length);
    if (admin && !was && location.hash === '#aprovar') render();
  } catch { /* banco sem amigos.sql ou sem conexão: segue sem a aba */ }
}

let settingUp = false;
const wantsSignup = () => location.hash === '#cadastro';
async function start() {
  const signed = await store.signedIn();
  $('login').hidden = signed || wantsSignup();
  $('signup').hidden = signed || !wantsSignup();
  $('signout').hidden = !signed || isLocal;
  $('view').hidden = $('tabs').hidden = !signed;
  if (!signed) return;
  try {
    const [, me] = await Promise.all([refresh(), isLocal ? null : store.me().catch(() => null)]);
    settingUp = Boolean(me?.active && !me.locked && 'city' in me);
    if (settingUp) { // apelido e cidade antes de usar o resto
      $('tabs').hidden = true;
      $('view').replaceChildren(...profileView({ store, toast, city: me.city, done: () => { location.hash = 'amigos'; start(); } }));
      return;
    }
    render();
    checkAdmin(me);
  } catch (e) {
    if (e.denied) $('tabs').hidden = true;
    $('view').replaceChildren(el('div', { className: 'empty' }, el('p', {}, e.message), el('button', { onclick: start }, 'Tentar de novo')));
  }
}

addEventListener('hashchange', async () => {
  if ($('view').hidden) return start(); // sem login: alterna entre Entrar e Criar cadastro
  if ($('tabs').hidden) return; // aguardando aprovação
  ui.openSet = ''; render(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', async () => {
  // Volta ao aplicativo: busca o que o outro aparelho gravou, sem atrapalhar uma edição aberta.
  if (document.hidden || $('view').hidden || dialog.open || isLocal) return;
  if (settingUp) return;
  if ($('tabs').hidden) return start(); // talvez já tenha sido aprovado
  try { await queue; await refresh(); checkAdmin(await store.me()); if (!/adicionar|foto|troca|listas|amigos|aprovar/.test(location.hash)) render(); } catch { /* tenta na próxima */ }
});
$('login').addEventListener('submit', async e => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  try { await store.signIn($('email').value, $('password').value); e.target.reset(); await start(); } catch (err) { toast(err.message); }
  button.disabled = false;
});
$('signup').addEventListener('submit', async e => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  try { await store.signUp($('new-email').value.trim(), $('new-password').value, $('who').value.trim()); e.target.reset(); await start(); } catch (err) { toast(err.message); }
  button.disabled = false;
});
$('signout').addEventListener('click', async () => { await store.signOut(); admin = false; $('approve').hidden = true; clearTrade(); items = []; byCard = new Map(); $('notice').hidden = true; stopCamera(); await start(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
