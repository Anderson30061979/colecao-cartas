-- Rodar depois de criar os logins em Authentication > Users.
-- Libera todos os logins que existem neste momento: confira a lista antes.
insert into public.members (user_id) select id from auth.users on conflict do nothing;
select u.email as liberado from public.members m join auth.users u on u.id = m.user_id;
