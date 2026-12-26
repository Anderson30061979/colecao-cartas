// Primeiro acesso: a criança monta o apelido e informa a cidade. O banco confere as opções e a disponibilidade.
import { el } from './ui.js';
import { loadCities, cityPicker } from './cities.js';

export function profileView(app) {
  const box = el('div', {}, el('p', { className: 'empty' }, 'Carregando...'));
  load();
  return [box];

  async function load() {
    try {
      const [options, cities] = await Promise.all([app.store.nickOptions(), loadCities()]);
      draw(options, cities);
    } catch (e) {
      box.replaceChildren(el('div', { className: 'empty' }, el('p', {}, e.message), el('button', { onclick: load }, 'Tentar de novo')));
    }
  }

  function draw(options, cities) {
    const any = list => list[Math.floor(Math.random() * list.length)];
    const pick = {};
    const shuffle = () => Object.assign(pick, { icon: any(options.icons), name: any(options.names), trait: any(options.traits), num: any(options.numbers) });
    shuffle();
    const title = el('p', { id: 'preview', className: 'preview' });
    const status = el('p', { id: 'free', role: 'status' });
    const send = el('button', { className: 'primary', disabled: true }, 'Ficar com este apelido');
    const icons = options.icons.map(i => el('button', { type: 'button', onclick: () => { pick.icon = i; show(); } }, i));
    const select = (key, list) => el('select', { id: 'nick-' + key, onchange: e => { pick[key] = key === 'num' ? Number(e.target.value) : e.target.value; check(); } }, list.map(v => el('option', { value: v }, String(v))));
    const name = select('name', options.names), trait = select('trait', options.traits), num = select('num', options.numbers);
    const place = cityPicker(cities, app.city);

    const show = () => {
      title.textContent = `${pick.icon} ${pick.name} ${pick.trait} ${pick.num}`;
      icons.forEach(b => b.setAttribute('aria-pressed', String(b.textContent === pick.icon)));
      name.value = pick.name; trait.value = pick.trait; num.value = pick.num;
    };
    let turn = 0;
    async function check() {
      const mine = ++turn;
      show();
      send.disabled = true;
      status.className = 'meta';
      status.textContent = 'Conferindo se está disponível...';
      await new Promise(ok => setTimeout(ok, 300)); // espera a pessoa parar de mexer
      if (mine !== turn) return;
      try {
        const free = await app.store.nickFree(pick);
        if (mine !== turn) return;
        status.className = free ? 'free' : 'taken';
        status.textContent = free ? '✓ Apelido disponível' : '✕ Já está em uso. Troque o número ou outra parte.';
        send.disabled = !free;
      } catch (e) {
        if (mine === turn) status.replaceChildren(e.message + ' ', el('button', { type: 'button', onclick: check }, 'Tentar de novo'));
      }
    }

    box.replaceChildren(el('form', { className: 'maker', onsubmit: async e => {
      e.preventDefault();
      send.disabled = true;
      try { await app.store.chooseNick({ ...pick, city: place.value() }); app.done(); } catch (err) { app.toast(err.message); check(); }
    } },
    el('h2', {}, 'Monte o seu apelido de treinador'),
    el('p', {}, 'É assim que os amigos vão ver você. Depois de escolhido, o apelido não muda mais.'),
    title, status,
    el('button', { type: 'button', onclick: () => { shuffle(); check(); } }, 'Sortear uma sugestão'),
    el('div', { className: 'icons', role: 'group', ariaLabel: 'Figura' }, icons),
    el('label', {}, 'Pokémon', name), el('div', { className: 'two' }, el('label', {}, 'Qualidade', trait), el('label', {}, 'Número', num)),
    el('h3', {}, 'Onde você mora'),
    el('p', { className: 'meta' }, 'Ajuda a saber com quem dá para trocar pessoalmente. Só amigos aprovados veem a cidade e o estado. Combine as trocas sempre com um responsável.'),
    ...place.fields, send));
    check();
  }
}
