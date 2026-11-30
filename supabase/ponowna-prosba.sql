-- Odrzucone konto nie jest ślepym zaułkiem: osoba bez dostępu może poprosić o dostęp jeszcze raz (najwyżej raz na dobę) —
-- wraca do „Czekają na zatwierdzenie”, a administratorzy (ranga z prawem „manage”) dostają powiadomienie.
-- Administrator przywraca też ręcznie: Osoby → Bez dostępu → Zatwierdź albo „Do oczekujących”.
create or replace function public.person_ask_again() returns void
language plpgsql security definer set search_path = public as $$
declare me people;
begin
  select * into me from people where id = auth.uid();
  if me.id is null then raise exception 'Zaloguj się.'; end if;
  if me.status <> 'rejected' then raise exception 'To konto nie jest odrzucone.'; end if;
  if greatest(me.requested, coalesce(me.changed, me.requested)) > now() - interval '1 day' then raise exception 'Prośbę można ponowić raz na dobę.'; end if;
  update people set status = 'pending', requested = now() where id = me.id;
  perform inbox_add(array(select distinct p.id from people p join ranks r on r.id = any (p.roles) where p.status = 'active' and r.manage),
    'Ponowna prośba o dostęp', coalesce(nullif(me.name, ''), me.email) || ' prosi jeszcze raz o dostęp do aplikacji.', './?osoby=1');
end $$;
revoke all on function public.person_ask_again() from public, anon;
grant execute on function public.person_ask_again() to authenticated;
