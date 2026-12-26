// Aprovar: convite, pedidos de cadastro e acessos. Só aparece para o administrador; o banco confere de novo.
import { el } from './ui.js';

export const inviteLink = () => `${location.origin}${location.pathname}#cadastro`;
export const inviteText = () => ['Oi! Usamos um aplicativo para organizar as cartas Pokémon e ver trocas possíveis entre amigos.', '',
  `Faça o cadastro por aqui: ${inviteLink()}`, '',
  'Depois eu aprovo o acesso. Os outros participantes veem só o apelido, a cidade (se você informar) e as cartas repetidas.'].join('\n');
export const isPending = p => !p.released && !p.refused;

export function approveView(app) {
  const box = el('div', {}, el('p', { className: 'empty' }, 'Carregando os pedidos...'));
  // Executa uma ação com o botão travado e recarrega a lista.
  const doing = (action, done) => async e => {
    e.target.disabled = true;
    try { await action(); app.toast(done); await load(); } catch (err) { app.toast(err.message); e.target.disabled = false; }
  };
  load();
  return [invite(), box];

  function invite() {
    const copy = async () => {
      try { await navigator.clipboard.writeText(inviteText()); app.toast('Convite copiado.'); } catch { app.toast('Não foi possível copiar.'); }
    };
    return el('section', { className: 'maker' }, el('h2', {}, 'Convidar um amigo'),
      el('p', {}, 'O responsável abre o link, cria a própria senha e o pedido aparece aqui. Sem a sua aprovação, a pessoa não vê nem grava nada.'),
      el('p', { className: 'meta mail' }, inviteLink()),
      el('div', { className: 'send' },
        el('a', { className: 'button primary', href: 'https://wa.me/?text=' + encodeURIComponent(inviteText()), target: '_blank', rel: 'noopener' }, 'Enviar no WhatsApp'),
        el('button', { onclick: copy }, 'Copiar convite')));
  }

  async function load() {
    let list;
    try { list = await app.store.people(); } catch (e) { return box.replaceChildren(el('div', { className: 'empty' }, el('p', {}, e.message), el('button', { onclick: load }, 'Tentar de novo'))); }
    app.pending(list.filter(isPending).length);
    const section = (title, people, empty) => people.length || empty
      ? [el('h2', { style: 'margin:28px 0 10px' }, title), people.length ? people.map(person) : el('p', { className: 'meta' }, empty)] : [];
    box.replaceChildren(
      ...section('Pedidos de cadastro', list.filter(isPending), 'Nenhum pedido esperando.').flat(),
      ...section('Com acesso', list.filter(p => p.released && p.active)).flat(),
      ...section('Bloqueados', list.filter(p => p.released && !p.active)).flat(),
      ...section('Recusados', list.filter(p => p.refused && !p.released)).flat());
  }

  function person(p) {
    const state = p.admin ? 'Administrador' : p.released ? (p.shared ? 'Usa o mesmo estoque que você' : 'Estoque próprio') : `Pedido de ${new Date(p.since).toLocaleDateString('pt-BR')}`;
    const block = el('button', { className: p.active ? 'danger' : '', onclick: doing(() => app.store.block(p.id, p.active), p.active ? 'Acesso bloqueado.' : 'Acesso desbloqueado.') }, p.active ? 'Bloquear' : 'Desbloquear');
    return el('article', { className: 'friend' },
      p.who ? el('b', { className: 'mail' }, p.who) : '',
      el('p', { className: p.who ? 'meta mail' : 'mail' }, p.email),
      el('p', { className: 'meta' }, state + (p.nick ? `. ${p.icon} ${p.nick}` : '')),
      p.admin ? '' : el('div', { className: 'chips' }, p.released ? block
        : p.refused ? el('button', { onclick: doing(() => app.store.refuse(p.id, true), 'O pedido voltou para a lista.') }, 'Desfazer recusa')
          : [el('button', { className: 'primary', onclick: doing(() => app.store.release(p.id, false), 'Aprovado. Avise a pessoa que já pode entrar.') }, 'Aprovar'),
            el('button', { className: 'danger', onclick: doing(() => app.store.refuse(p.id, false), 'Pedido recusado.') }, 'Recusar'), shared(p)]));
  }
  // Compartilhar dá poder de alterar o estoque: pede um segundo toque.
  function shared(p) {
    let sure = false;
    return el('button', { onclick: e => {
      if (!sure) { sure = true; e.target.textContent = 'Confirmar: poderá alterar as suas cartas'; return; }
      doing(() => app.store.release(p.id, true), 'Aprovado no mesmo estoque que o seu.')(e);
    } }, 'É da minha casa: usar o meu estoque');
  }
}
