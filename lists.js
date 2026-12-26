// Conclusão das coleções e listas de faltantes e repetidas para compartilhar.
import { el, count, total } from './ui.js';
import { loadCatalog } from './catalog.js';

const percent = (n, of) => (of ? Math.floor(n / of * 100) : 0); // arredonda para baixo: 100% só com a coleção completa
// Cartas numeradas até o total impresso ("/128"). As demais são especiais, acima da numeração.
const isBase = (c, set) => /^\d+$/.test(c.localId) && Number(c.localId) <= set.official;

// Coleções iniciadas, da mais completa para a menos. byCard: código da carta -> versões no estoque.
export function progress(sets, byCard) {
  return sets.map(set => {
    const base = set.official ? set.cards.filter(c => isBase(c, set)) : [];
    const have = set.cards.filter(c => byCard.has(c.id)).length;
    const haveBase = base.filter(c => byCard.has(c.id)).length;
    return { set, have, all: set.cards.length, pct: percent(have, set.cards.length), haveBase, base: base.length, pctBase: percent(haveBase, base.length) };
  }).filter(p => p.have).sort((a, b) => b.pct - a.pct || b.have - a.have);
}

export function missing(set, byCard, special = true) {
  return set.cards.filter(c => !byCard.has(c.id) && (special || !set.official || isBase(c, set)));
}
export function repeated(set, byCard) {
  return set.cards.map(c => ({ card: c, list: byCard.get(c.id) ?? [] })).filter(x => total(x.list) > 1)
    .map(({ card, list }) => ({ card, spare: total(list) - 1, langs: [...new Set(list.map(i => i.language.toUpperCase()))] }));
}

// Texto no formato do WhatsApp: *negrito* e uma carta por linha, sem valores nem observações.
export function listText(kind, set, byCard, special) {
  if (kind === 'missing') {
    const list = missing(set, byCard, special);
    return list.length
      ? [`*${set.name}*`, `Faltam ${count(list.length, 'carta', 'cartas')}:`, '', ...list.map(c => `${c.localId} ${c.name}`)].join('\n')
      : `*${set.name}*\nNenhuma carta faltando.`;
  }
  const list = repeated(set, byCard);
  return list.length
    ? [`*${set.name}*`, `${count(list.reduce((n, x) => n + x.spare, 0), 'repetida', 'repetidas')} para trocar:`, '',
      ...list.map(x => `${x.card.localId} ${x.card.name}${x.spare > 1 ? ` (${x.spare})` : ''}${x.langs.join() === 'PT' ? '' : ' ' + x.langs.join('/')}`)].join('\n')
    : `*${set.name}*\nNenhuma carta repetida.`;
}

function sheet(kind, set, byCard, special) {
  const cell = v => { const s = String(v); return `"${(/^[=+@-]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const rows = kind === 'missing'
    ? [['Coleção', 'Número', 'Carta'], ...missing(set, byCard, special).map(c => [set.name, c.localId, c.name])]
    : [['Coleção', 'Número', 'Carta', 'Sobrando', 'Idiomas'], ...repeated(set, byCard).map(x => [set.name, x.card.localId, x.card.name, x.spare, x.langs.join('/')])];
  return '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n'); // BOM e ponto e vírgula: abre certo no Excel em português
}

const ui = { kind: 'missing', set: '', special: true };

export function listsView(app) {
  const box = el('div', {}, el('p', { className: 'empty' }, 'Carregando as coleções...'));
  load();
  return [box];

  async function load() {
    const byCard = app.byCard();
    if (!byCard.size) return box.replaceChildren(el('p', { className: 'empty' }, 'Adicione cartas para ver o percentual das coleções e gerar as listas.'));
    try {
      const all = [...byCard.values()].flat();
      const parts = await Promise.all([
        all.some(i => i.catalog !== 'ja') ? loadCatalog('pt') : null,
        all.some(i => i.catalog === 'ja') ? loadCatalog('ja') : null
      ]);
      const sets = parts.filter(Boolean).flatMap(p => p.sets);
      draw(progress(sets, byCard), byCard);
    } catch {
      box.replaceChildren(el('div', { className: 'empty' }, el('p', {}, 'Não foi possível carregar o catálogo. Verifique a conexão.'), el('button', { onclick: load }, 'Tentar de novo')));
    }
  }

  function draw(started, byCard) {
    if (!started.some(p => p.set.id === ui.set)) ui.set = started[0].set.id;
    const maker = el('section', { className: 'maker', id: 'maker' });
    const choose = (kind, id) => { ui.kind = kind; ui.set = id; drawMaker(); maker.scrollIntoView({ block: 'start', behavior: 'smooth' }); };

    function drawMaker() {
      const p = started.find(x => x.set.id === ui.set);
      const text = listText(ui.kind, p.set, byCard, ui.special);
      const empty = !(ui.kind === 'missing' ? missing(p.set, byCard, ui.special) : repeated(p.set, byCard)).length;
      const chip = (kind, label) => el('button', { 'aria-pressed': String(ui.kind === kind), onclick: () => { ui.kind = kind; drawMaker(); } }, label);
      const file = () => {
        const url = URL.createObjectURL(new Blob([sheet(ui.kind, p.set, byCard, ui.special)], { type: 'text/csv' }));
        el('a', { href: url, download: `${ui.kind === 'missing' ? 'faltantes' : 'repetidas'}-${p.set.id}.csv` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };
      const copy = async () => {
        try { await navigator.clipboard.writeText(text); app.toast('Lista copiada.'); } catch { preview.select(); app.toast('Selecione o texto e copie.'); }
      };
      const preview = el('textarea', { id: 'list-text', readOnly: true, rows: 9, value: text, ariaLabel: 'Lista pronta para enviar' });
      maker.replaceChildren(
        el('h2', {}, 'Lista para compartilhar'),
        el('label', {}, 'Coleção', el('select', { id: 'list-set', onchange: e => { ui.set = e.target.value; drawMaker(); } }, started.map(x => el('option', { value: x.set.id, selected: x.set.id === ui.set }, x.set.name)))),
        el('div', { className: 'chips' }, chip('missing', 'Faltantes'), chip('repeated', 'Repetidas')),
        ui.kind === 'missing' && p.base && p.base < p.all ? el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: ui.special, onchange: e => { ui.special = e.target.checked; drawMaker(); } }), `Incluir as especiais, acima do número ${p.set.official}`) : '',
        preview,
        empty ? '' : el('div', { className: 'send' },
          el('a', { className: 'button primary', href: 'https://wa.me/?text=' + encodeURIComponent(text), target: '_blank', rel: 'noopener' }, 'Enviar no WhatsApp'),
          navigator.share ? el('button', { onclick: () => navigator.share({ text }).catch(() => {}) }, 'Outro aplicativo') : '',
          el('button', { onclick: copy }, 'Copiar'),
          el('button', { onclick: file }, 'Baixar planilha')));
    }
    drawMaker();
    box.replaceChildren(maker, el('h2', { style: 'margin:24px 0 10px' }, 'Conclusão das coleções'),
      el('div', { className: 'done' }, started.map(p => el('article', {},
        el('div', { className: 'row' }, el('b', {}, p.set.name), el('b', { className: 'pct' }, `${p.pct}%`)),
        el('progress', { max: p.all, value: p.have, ariaLabel: `${p.pct}% de ${p.set.name}` }),
        el('p', { className: 'meta' }, `${p.have} de ${p.all} cartas${p.base && p.base < p.all ? `. Só a numeração até ${p.set.official}: ${p.haveBase} de ${p.base}, ${p.pctBase}%` : ''}`),
        el('div', { className: 'chips' },
          el('button', { onclick: () => choose('missing', p.set.id) }, `Faltam ${p.all - p.have}`),
          el('button', { onclick: () => choose('repeated', p.set.id) }, `Repetidas: ${repeated(p.set, byCard).reduce((n, x) => n + x.spare, 0)}`))))));
  }
}
