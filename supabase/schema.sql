-- Coleção Pokémon: estrutura do banco. Rodar uma vez no SQL Editor do Supabase.
-- Só quem estiver em public.members lê ou grava, mesmo que alguém consiga criar um login.

create table public.members (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table public.items (
  id         uuid primary key default gen_random_uuid(),
  card_id    text not null,                 -- código da carta na TCGdex, ex.: 30th-025
  catalog    text not null check (catalog in ('pt','en','ja')), -- catálogo de onde vieram nome e imagem
  name       text not null,
  set_id     text not null,
  set_name   text not null,
  local_id   text not null,
  image      text,
  language   text not null default 'pt' check (language in ('pt','en','ja')), -- idioma impresso na carta
  variant    text not null default 'normal' check (variant in ('normal','holo','reverse','first')),
  condition  text not null default 'NM' check (condition in ('M','NM','SP','MP','HP','D')),
  quantity   integer not null check (quantity > 0),
  trade_qty  integer not null default 0 check (trade_qty >= 0),
  price_br   numeric(10,2) check (price_br >= 0),  -- preço no Brasil, digitado, já no estado da carta
  notes      text not null default '' check (length(notes) <= 1000),
  updated_at timestamptz not null default now(),
  check (trade_qty <= quantity),
  unique (card_id, language, variant, condition)
);

create function public.touch_item() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger touch_item before update on public.items
  for each row execute function public.touch_item();

alter table public.members enable row level security;
alter table public.items   enable row level security;

create policy "ver o próprio acesso" on public.members for select to authenticated
  using (user_id = (select auth.uid()));
create policy "membros usam a coleção" on public.items for all to authenticated
  using      (exists (select 1 from public.members m where m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.members m where m.user_id = (select auth.uid())));

revoke all on public.members, public.items from anon, authenticated;
grant select on public.members to authenticated;
grant select, insert, update, delete on public.items to authenticated;

-- Soma ou retira cópias em um só passo, para dois aparelhos não apagarem a contagem um do outro.
create function public.change_copies(p jsonb, delta integer) returns setof public.items
language plpgsql security invoker set search_path = '' as $$
declare r public.items;
begin
  if delta > 0 then
    return query
    insert into public.items as i (card_id, catalog, name, set_id, set_name, local_id, image, language, variant, condition, quantity)
    values (p->>'card_id', p->>'catalog', p->>'name', p->>'set_id', p->>'set_name', p->>'local_id', p->>'image',
            p->>'language', p->>'variant', p->>'condition', delta)
    on conflict (card_id, language, variant, condition) do update set quantity = i.quantity + excluded.quantity
    returning i.*;
  elsif delta < 0 then
    select * into r from public.items i
      where i.card_id = p->>'card_id' and i.language = p->>'language'
        and i.variant = p->>'variant' and i.condition = p->>'condition' for update;
    if not found then return; end if;
    if r.quantity + delta <= 0 then
      delete from public.items i where i.id = r.id;
    else
      return query update public.items i
        set quantity = r.quantity + delta, trade_qty = least(i.trade_qty, r.quantity + delta)
        where i.id = r.id returning i.*;
    end if;
  end if;
end $$;
revoke execute on function public.change_copies(jsonb, integer) from public, anon;
grant  execute on function public.change_copies(jsonb, integer) to authenticated;
