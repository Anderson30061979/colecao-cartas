// Onde o estoque fica: no Supabase ou, sem configuração, só neste aparelho (modo de teste).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const isLocal = !SUPABASE_URL || !SUPABASE_KEY;
const LOCAL = 'colecao-teste-v1';
const COPY = 'colecao-copia-v1';
const FRIENDS = 'amigos.sql';
const SIGNUP = 'cadastro.sql';
const PROFILE = 'apelido.sql';
const read = k => { try { return JSON.parse(localStorage.getItem(k)) ?? []; } catch { return []; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const sameVersion = (a, b) => ['card_id', 'language', 'variant', 'condition'].every(k => a[k] === b[k]);
const duplicate = () => new Error('Esta versão da carta já está no estoque. Ajuste a quantidade nela.');

const local = {
  async signedIn() { return true; },
  async list() { return { items: read(LOCAL), offline: false }; },
  async change(card, delta) {
    const all = read(LOCAL);
    let it = all.find(x => sameVersion(x, card));
    if (!it) {
      if (delta <= 0) return;
      it = { ...card, id: crypto.randomUUID(), quantity: 0, trade_qty: 0, price_br: null, notes: '' };
      all.push(it);
    }
    it.quantity += delta;
    it.trade_qty = Math.min(it.trade_qty, Math.max(it.quantity, 0));
    write(LOCAL, all.filter(x => x.quantity > 0));
  },
  async update(id, patch) {
    const all = read(LOCAL);
    const it = all.find(x => x.id === id);
    if (!it) throw new Error('Esta carta não está mais no estoque.');
    const next = { ...it, ...patch };
    if (all.some(x => x.id !== id && sameVersion(x, next))) throw duplicate();
    Object.assign(it, next);
    write(LOCAL, all);
  },
  async remove(id) { write(LOCAL, read(LOCAL).filter(x => x.id !== id)); },
  async trade(give, receive, summary) {
    const before = localStorage.getItem(LOCAL);
    try {
      for (const g of give) {
        const it = read(LOCAL).find(x => sameVersion(x, g));
        if (!it || it.quantity < g.qty) throw new Error(`O estoque não tem ${g.qty} cópia(s) de ${g.name}. Atualize a troca.`);
        await local.change(g, -g.qty);
      }
      for (const { qty, price_br, ...card } of receive) {
        await local.change(card, qty);
        if (price_br != null) await local.update(read(LOCAL).find(x => sameVersion(x, card)).id, { price_br });
      }
      write('trocas-teste-v1', [...read('trocas-teste-v1'), { made_at: new Date().toISOString(), give, receive, summary }]);
    } catch (e) { localStorage.setItem(LOCAL, before ?? '[]'); throw e; }
  },
  async saveValues(row) { write('valores-teste-v1', [...read('valores-teste-v1').filter(x => x.day !== row.day), row]); },
  async history() { return read('valores-teste-v1').sort((a, b) => a.day.localeCompare(b.day)); }
};

function remote() {
  const db = self.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const check = ({ data, error }, file = 'etapa3.sql') => {
    if (!error) return data;
    if (error.code === '23505') throw duplicate();
    if (['42P01', 'PGRST202', 'PGRST205'].includes(error.code)) throw new Error(`Falta rodar o arquivo ${file} no Supabase.`);
    throw new Error(/fetch|network/i.test(error.message) ? 'Sem conexão. Nada foi alterado.' : error.message);
  };
  return {
    async signedIn() { return Boolean((await db.auth.getSession()).data.session); },
    async signIn(email, password) {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.code === 'invalid_credentials' ? 'E-mail ou senha incorretos.' : error.message);
    },
    // Cria a conta. Ela não dá acesso a nada até o administrador aprovar.
    async signUp(email, password, who) {
      const { data, error } = await db.auth.signUp({ email, password, options: { data: { who } } });
      if (error) {
        const known = {
          user_already_exists: 'Este e-mail já tem cadastro. Use Entrar.', email_exists: 'Este e-mail já tem cadastro. Use Entrar.',
          signup_disabled: 'O cadastro está desativado. Fale com o administrador.', weak_password: 'Escolha uma senha mais difícil.',
          email_address_invalid: 'Confira o e-mail.', over_request_rate_limit: 'Muitas tentativas. Espere alguns minutos.'
        };
        const mail = ['email_address_not_authorized', 'over_email_send_rate_limit'].includes(error.code);
        throw new Error(known[error.code] ?? (mail ? 'O cadastro ainda não está pronto: o administrador precisa desligar a confirmação de e-mail.' : /fetch|network/i.test(error.message) ? 'Sem conexão. Tente de novo.' : error.message));
      }
      if (!data.session) throw new Error('O cadastro ficou esperando a confirmação do e-mail. Avise o administrador.');
    },
    async changePassword(old, password) {
      const { data: { session } } = await db.auth.getSession();
      const { error: wrong } = await db.auth.signInWithPassword({ email: session.user.email, password: old });
      if (wrong) throw new Error(wrong.code === 'invalid_credentials' ? 'A senha atual está incorreta.' : wrong.message);
      const { error } = await db.auth.updateUser({ password, current_password: old });
      if (error) throw new Error({ same_password: 'A senha nova precisa ser diferente da atual.', weak_password: 'Escolha uma senha mais difícil.' }[error.code] ?? error.message);
    },
    async signOut() { await db.auth.signOut({ scope: 'local' }); localStorage.removeItem(COPY); },
    async list() {
      try {
        const items = [];
        for (let from = 0; ; from += 1000) { // o Supabase devolve no máximo 1000 linhas por vez
          const page = check(await db.from('items').select('*').order('id').range(from, from + 999));
          items.push(...page);
          if (page.length < 1000) break;
        }
        if (!items.length) {
          const me = await db.rpc('me');
          const old = me.error?.code === 'PGRST202'; // banco ainda sem amigos.sql
          const profile = old ? { active: check(await db.from('members').select('user_id')).length > 0 } : check(me);
          if (!profile?.active) {
            localStorage.removeItem(COPY);
            throw Object.assign(new Error(profile && !old ? 'Este acesso está bloqueado. Fale com o administrador.' : 'Seu cadastro foi recebido e espera a aprovação do administrador.'), { denied: true });
          }
        }
        try { write(COPY, items); } catch { /* sem espaço: segue sem cópia */ }
        return { items, offline: false };
      } catch (e) {
        if (e.denied) throw e;
        if (localStorage.getItem(COPY)) return { items: read(COPY), offline: true };
        throw e;
      }
    },
    async change(card, delta) { check(await db.rpc('change_copies', { p: card, delta })); },
    async update(id, patch) {
      if (!check(await db.from('items').update(patch).eq('id', id).select('id')).length) throw new Error('Esta carta não está mais no estoque.');
    },
    async remove(id) { check(await db.from('items').delete().eq('id', id)); },
    async trade(give, receive, summary) { check(await db.rpc('apply_trade', { give, receive, summary })); },
    async saveValues(row, prices) {
      check(await db.from('value_history').upsert(row));
      if (prices.length) check(await db.from('prices').upsert(prices));
    },
    async history() { return check(await db.from('value_history').select('*').order('day', { ascending: false }).limit(400)).reverse(); },
    async me() { return check(await db.rpc('me'), FRIENDS); },
    async nickOptions() { return check(await db.rpc('nick_options'), PROFILE); },
    async nickFree({ name, trait, num }) { return check(await db.rpc('nick_free', { name, trait, num }), PROFILE); },
    async chooseNick({ icon, name, trait, num, city }) { check(await db.rpc('choose_nick', { icon, name, trait, num, city }), PROFILE); },
    async setCity(city) { check(await db.rpc('set_city', { city }), PROFILE); },
    async friends() { return check(await db.rpc('friends_board'), FRIENDS); },
    async people() { return check(await db.rpc('admin_people'), FRIENDS); },
    async release(person, shared) { check(await db.rpc('admin_release', { person, shared }), FRIENDS); },
    async refuse(person, undo) { check(await db.rpc('admin_refuse', { person, undo }), SIGNUP); },
    async block(person, blocked) { check(await db.rpc('admin_block', { person, blocked }), FRIENDS); }
  };
}

export const store = isLocal ? local : remote();
