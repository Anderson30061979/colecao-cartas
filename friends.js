// Amigos: apelido de treinador, trocas possíveis e, para o administrador, os acessos.
import { el, picture, count, total, toItem, LANGS } from './ui.js';
import { loadCatalog } from './catalog.js';
import { worthAll, range, PARENT_LIMIT } from './value.js';
import { startTrade, valueGap, FAIR, NEAR } from './trade.js';

// Os dados do amigo valem só como código da carta: nome e imagem vêm sempre do catálogo.
export function fromCatalog(rows, cards) {
  return rows.filter(r => cards.has(r.card_id))
    .map((r, i) => ({ ...toItem(cards.get(r.card_id), r.language, r.variant, r.condition), id: `${r.card_id}|${i}`, copies: r.copies, price_br: null }));
}

// Do amigo: repetidas dele que faltam aqui, em coleções que vocês já começaram.
// Daqui: as repetidas que faltam para ele (o banco já responde quais), uma versão por carta.
export function crossing(theirSpare, wanted, byCard) {
  const started = new Set([...byCard.values()].map(l => l[0].set_id));
  const get = theirSpare.filter(c => !byCard.has(c.card_id) && started.has(c.set_id));
  const give = wanted.map(id => byCard.get(id)).filter(l => l && total(l) > 1)
    .map(l => [...l].sort((a, b) => (b.trade_qty > 0) - (a.trade_qty > 0) || b.quantity - a.quantity)[0])
    .map(own => ({ ...own, own, price_br: null })); // compara pelo preço internacional, igual para os dois lados
  return { get, give };
}

// Pares de valor parecido nos dois mercados. Cada carta aparece uma vez, do par mais próximo ao mais distante.
export function pairs(give, get, values) {
  const priced = c => { const v = values.get(c.id); return v?.eu > 0 && v.us > 0 ? v : null; };
  const all = [];
  for (const g of give) for (const r of get) {
    const a = priced(g), b = priced(r);
    if (!a || !b) continue;
    const off = valueGap(a, b);
    if (off <= NEAR) all.push({ give: g, get: r, off, a, b, parents: Math.max(a.high, b.high, g.own?.price_br ?? 0) > PARENT_LIMIT });
  }
  all.sort((x, y) => x.off - y.off);
  const used = new Set();
  return all.filter(p => {
    const keys = ['a' + p.give.card_id, 'b' + p.get.card_id];
    if (keys.some(k => used.has(k))) return false;
    keys.forEach(k => used.add(k));
    return true;
  });
}

const words = c => [c.set_name, `nº ${c.local_id}`, LANGS[c.language].toLowerCase(), c.condition].join(', ');

export function friendsView(app) {
  const mine = el('section', { className: 'maker' }, el('p', {}, 'Carregando...'));
  const board = el('div');
  const people = el('div');
  // Executa uma ação com o botão travado e recarrega a parte da tela que mudou.
  const doing = (action, after) => async e => {
    e.target.disabled = true;
    try { await action(); await after(); } catch (err) { app.toast(err.message); e.target.disabled = false; }
  };

  if (app.local || app.offline()) {
    return [el('p', { className: 'empty' }, app.local ? 'No modo de teste não há amigos: esta tela precisa do banco de dados e do login.' : 'Sem conexão. Abra de novo quando houver internet.')];
  }
  load();
  return [mine, board, people];

  async function load() {
    let me;
    try { me = await app.store.me(); } catch (e) { return mine.replaceChildren(el('p', {}, e.message), el('button', { onclick: load }, 'Tentar de novo')); }
    drawMe(me);
    loadBoard();
    if (me.admin) loadPeople();
  }

  function drawMe(me) {
    mine.replaceChildren(
      el('p', { className: 'meta' }, 'Seu apelido de treinador'),
      el('h2', { id: 'nick' }, `${me.icon} ${me.nick}`),
      el('p', { className: 'meta' }, me.locked ? 'É assim que os amigos veem você.' : 'É assim que os amigos vão ver você. Sorteie até gostar: depois de escolhido, o apelido não muda mais.'),
      me.locked ? '' : el('div', { className: 'send' },
        el('button', { onclick: doing(() => app.store.drawNick(), load) }, 'Sortear outro'),
        el('button', { className: 'primary', onclick: doing(() => app.store.keepNick(), load) }, 'Ficar com este')));
  }

  async function loadBoard() {
    const title = el('h2', { style: 'margin:24px 0 10px' }, 'Trocas possíveis com amigos');
    board.replaceChildren(title, el('p', { className: 'meta' }, 'Comparando as repetidas...'));
    try {
      const friends = await app.store.friends();
      if (!friends.length) return board.replaceChildren(title, el('p', { className: 'meta' }, 'Nenhum amigo liberado ainda.'));
      const spare = friends.flatMap(f => f.spare);
      const parts = await Promise.all([spare.some(c => c.catalog !== 'ja') ? loadCatalog('pt') : null, spare.some(c => c.catalog === 'ja') ? loadCatalog('ja') : null]);
      const cards = new Map(parts.filter(Boolean).flatMap(p => p.cards).map(c => [c.id, c]));
      board.replaceChildren(title,
        el('p', { className: 'meta' }, 'Os amigos veem só o seu apelido, as suas repetidas e quais repetidas deles faltam para você. O valor da sua coleção e as observações não aparecem para eles.'),
        ...friends.map(f => friendCard(f, cards)));
    } catch (e) {
      board.replaceChildren(title, el('p', {}, e.message), el('button', { onclick: loadBoard }, 'Tentar de novo'));
    }
  }

  function friendCard(f, cards) {
    const spare = fromCatalog(f.spare, cards);
    const { get, give } = crossing(spare, f.wanted, app.byCard());
    const ideas = el('div');
    const list = (text, items) => items.length ? el('details', { className: 'guide' }, el('summary', {}, `${text}: ${new Set(items.map(c => c.card_id)).size}`),
      el('div', { className: 'found' }, items.map(c => el('div', { className: 'mini' }, picture(c), el('span', {}, el('b', {}, c.name), el('span', { className: 'meta' }, words(c) + (c.copies > 1 ? `, ${c.copies} sobrando` : ''))))))) : '';
    showPairs(ideas, f, give, get);
    return el('article', { className: 'friend' }, el('h3', {}, `${f.icon} ${f.nick}`), ideas,
      list('Repetidas do amigo que faltam para vocês', get), list('Repetidas de vocês que faltam para o amigo', give), list('Todas as repetidas do amigo', spare));
  }

  async function showPairs(box, f, give, get) {
    if (!give.length || !get.length) {
      return box.replaceChildren(el('p', { className: 'meta' }, !f.spare.length ? 'Este amigo ainda não tem repetidas.'
        : give.length ? 'As repetidas deste amigo não completam as coleções de vocês.' : get.length ? 'Nenhuma repetida de vocês falta para este amigo.' : 'Nenhuma troca completa as coleções dos dois agora.'));
    }
    box.replaceChildren(el('p', { className: 'meta' }, 'Comparando os valores...'));
    const values = await worthAll([...give, ...get]);
    const found = pairs(give, get, values);
    const draw = limit => box.replaceChildren(
      found.length ? el('p', { className: 'meta' }, 'Cartas de valor parecido que completam a coleção dos dois. Toque para analisar a troca.')
        : el('p', { className: 'meta' }, 'Há cartas que interessam aos dois, mas nenhum par de valor parecido. Vejam as listas abaixo.'),
      el('div', { className: 'found' }, found.slice(0, limit).map(p => el('button', { onclick: () => { startTrade(p.give.own, p.get); location.hash = 'troca'; } },
        el('span', { className: 'thumbs' }, picture(p.give), picture(p.get)),
        el('span', {}, el('b', {}, `Dar ${p.give.name} ${p.give.local_id}`), el('span', { className: 'worth' }, range(p.a)),
          el('b', {}, `Receber ${p.get.name} ${p.get.local_id}`), el('span', { className: 'worth' }, range(p.b)),
          el('span', { className: 'meta' }, (p.parents ? 'Pede autorização dos pais. ' : '') + (p.off <= FAIR ? 'Valor equilibrado' : `Diferença de até ${Math.ceil(p.off * 100)}%`)))))),
      found.length > limit ? el('button', { style: 'margin-top:8px', onclick: () => draw(found.length) }, `Ver mais ${found.length - limit}`) : '');
    draw(5);
  }

  async function loadPeople() {
    const title = el('h2', { style: 'margin:28px 0 10px' }, 'Acessos');
    let list;
    try { list = await app.store.people(); } catch (e) { return people.replaceChildren(title, el('p', {}, e.message)); }
    const state = p => p.admin ? 'Administrador' : !p.released ? 'Aguardando liberação' : !p.active ? 'Bloqueado' : p.shared ? 'Usa o mesmo estoque que você' : 'Amigo, com estoque próprio';
    people.replaceChildren(title,
      el('p', { className: 'meta' }, 'Só você, como administrador, vê esta parte. Crie o login no Supabase, em Authentication > Users, e libere aqui.'),
      ...list.map(p => el('article', { className: 'friend' },
        el('b', { className: 'mail' }, p.email), el('p', { className: 'meta' }, state(p) + (p.nick ? `. ${p.icon} ${p.nick}` : '')),
        p.admin ? '' : el('div', { className: 'chips' }, p.released
          ? el('button', { className: p.active ? 'danger' : '', onclick: doing(() => app.store.block(p.id, p.active), async () => { await loadPeople(); loadBoard(); }) }, p.active ? 'Bloquear' : 'Desbloquear')
          : [el('button', { onclick: doing(() => app.store.release(p.id, false), async () => { await loadPeople(); loadBoard(); }) }, 'Liberar com estoque próprio'),
            confirmShared(p)]))));
  }
  // Compartilhar dá poder de alterar o estoque: pede um segundo toque.
  function confirmShared(p) {
    let sure = false;
    return el('button', { onclick: e => {
      if (!sure) { sure = true; e.target.textContent = 'Confirmar: poderá alterar o seu estoque'; return; }
      doing(() => app.store.release(p.id, true), loadPeople)(e);
    } }, 'Liberar no meu estoque');
  }
}
