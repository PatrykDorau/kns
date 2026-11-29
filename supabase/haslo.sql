-- Logowanie e-mailem i hasłem (obok Google): konto z hasłem trafia do „people” (prośba o dostęp) dopiero, gdy właściciel
-- potwierdzi adres linkiem z maila — inaczej ktoś mógłby zająć cudzy adres (people.email jest unikalny) i zablokować
-- późniejsze logowanie tej osoby przez Google. Konta Google mają adres potwierdzony od razu — bez zmian.
-- Uruchamiać po schema.sql. Można wielokrotnie.

create or replace function public.add_person_from_user(u auth.users) returns void
language plpgsql security definer set search_path = public as $$
declare admin boolean := exists (select 1 from admin_emails where lower(email) = lower(u.email));
begin
  insert into people (id, email, name, status, roles)
  values (u.id, lower(u.email), coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''),
          case when admin then 'active' else 'pending' end,
          case when admin then array['czlonek', 'admin'] else '{}'::text[] end)
  on conflict (id) do nothing;
end $$;
revoke all on function public.add_person_from_user(auth.users) from public, anon, authenticated;

-- nowe konto: od razu tylko z potwierdzonym adresem (Google); z hasłem — czeka na potwierdzenie
create or replace function public.on_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null then perform add_person_from_user(new); end if;
  return new;
end $$;
revoke all on function public.on_new_user() from public, anon, authenticated;

-- adres potwierdzony linkiem z maila — teraz prośba o dostęp
create or replace function public.on_user_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then perform add_person_from_user(new); end if;
  return new;
end $$;
revoke all on function public.on_user_confirmed() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.on_new_user();
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users for each row execute function public.on_user_confirmed();
