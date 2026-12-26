-- Histórico de valores e trocas. Rodar uma vez, depois de schema.sql.

-- Valor total da coleção por dia, em reais, em cada mercado de referência.
create table public.value_history (
  day      date primary key,
  eu       numeric(12,2) not null,
  us       numeric(12,2) not null,
  copies   integer not null,
  unpriced integer not null
);

-- Preço de cada carta por dia, com o câmbio usado (Banco Central).
create table public.prices (
  day      date not null,
  card_id  text not null,
  variant  text not null,
  eur      numeric(12,2),        -- Cardmarket
  usd      numeric(12,2),        -- TCGplayer
  eur_brl  numeric(10,4) not null,
  usd_brl  numeric(10,4) not null,
  primary key (day, card_id, variant)
);

create table public.trades (
  id      uuid primary key default gen_random_uuid(),
  made_at timestamptz not null default now(),
  give    jsonb not null,
  receive jsonb not null,
  summary jsonb not null         -- valores no momento da troca
);

alter table public.value_history enable row level security;
alter table public.prices        enable row level security;
alter table public.trades        enable row level security;

create policy "membros" on public.value_history for all to authenticated
  using      (exists (select 1 from public.members m where m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.members m where m.user_id = (select auth.uid())));
create policy "membros" on public.prices for all to authenticated
  using      (exists (select 1 from public.members m where m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.members m where m.user_id = (select auth.uid())));
create policy "membros" on public.trades for all to authenticated
  using      (exists (select 1 from public.members m where m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.members m where m.user_id = (select auth.uid())));

revoke all on public.value_history, public.prices, public.trades from anon, authenticated;
grant select, insert, update on public.value_history, public.prices to authenticated;
grant select, insert on public.trades to authenticated;

-- Conclui a troca de uma vez: ou tudo é gravado, ou nada muda.
create function public.apply_trade(give jsonb, receive jsonb, summary jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare c jsonb; have integer; n integer;
begin
  if jsonb_array_length(give) + jsonb_array_length(receive) = 0 then
    raise exception 'A troca está vazia.';
  end if;
  for c in select * from jsonb_array_elements(give || receive) loop
    if coalesce((c->>'qty')::integer, 0) < 1 then raise exception 'Quantidade inválida.'; end if;
  end loop;
  for c in select * from jsonb_array_elements(give) loop
    n := (c->>'qty')::integer;
    select i.quantity into have from public.items i
      where i.card_id = c->>'card_id' and i.language = c->>'language'
        and i.variant = c->>'variant' and i.condition = c->>'condition' for update;
    if have is null or have < n then
      raise exception 'O estoque não tem % cópia(s) de %. Atualize a troca.', n, c->>'name';
    end if;
    perform public.change_copies(c, -n);
  end loop;
  for c in select * from jsonb_array_elements(receive) loop
    perform public.change_copies(c, (c->>'qty')::integer);
    if c->>'price_br' is not null then
      update public.items i set price_br = (c->>'price_br')::numeric
        where i.card_id = c->>'card_id' and i.language = c->>'language'
          and i.variant = c->>'variant' and i.condition = c->>'condition';
    end if;
  end loop;
  insert into public.trades (give, receive, summary) values (give, receive, summary);
end $$;
revoke execute on function public.apply_trade(jsonb, jsonb, jsonb) from public, anon;
grant  execute on function public.apply_trade(jsonb, jsonb, jsonb) to authenticated;
