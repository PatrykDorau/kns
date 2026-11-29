-- Prośby o ogłoszenie na nabożeństwie (#112): członek wpisuje, co prowadzący ma ogłosić (np. „Szlachetna Paczka — zbiórka
-- do 10.12”) i na które nabożeństwo. Prowadzący widzi listę na dany dzień i odhacza ogłoszone (kto i kiedy — zapisane).
-- Prowadzący nie jest nigdzie zapisany na stałe, więc listę widzi i odhacza każdy zatwierdzony członek; usuwa autor
-- albo osoba z prawem edycji. Powiadomienie: organizatorzy nabożeństw (ranga „organizator”) i prowadzący z programu
-- (gdy wpisany imieniem). Dostęp tylko przez funkcje. Uruchamiać po skrzynka.sql. Można wielokrotnie.

create table if not exists public.stage_requests (
  id bigint generated always as identity primary key,
  person uuid references public.people (id) on delete set null,
  service_date date not null,
  text text not null,
  done boolean not null default false,
  done_by uuid references public.people (id) on delete set null,
  done_at timestamptz,
  created timestamptz not null default now()
);
create index if not exists stage_requests_date on public.stage_requests (service_date);
alter table public.stage_requests enable row level security;
revoke all on public.stage_requests from anon, authenticated;

create or replace function public.stage_req_add(d date, t text) returns bigint
language plpgsql security definer set search_path = public as $$
declare rid bigint; who text; host text;
begin
  if not is_active() then raise exception 'Tylko zatwierdzeni członkowie mogą prosić o ogłoszenie.'; end if;
  if coalesce(trim(t), '') = '' then raise exception 'Wpisz, co ogłosić.'; end if;
  if d is null or d < current_date or d > current_date + 120 then raise exception 'Wybierz nabożeństwo (dziś albo później).'; end if;
  if (select count(*) from stage_requests where person = auth.uid() and created > now() - interval '1 hour') >= 10 then raise exception 'Za dużo próśb naraz — spróbuj za chwilę.'; end if;
  insert into stage_requests (person, service_date, text) values (auth.uid(), d, left(trim(t), 1000)) returning id into rid;
  select coalesce(nullif(name, ''), split_part(email, '@', 1)) into who from people where id = auth.uid();
  -- prowadzący z programu nabożeństwa (gdy wpisany) — po imieniu i nazwisku
  select lower(trim(it ->> 'person')) into host from services s, jsonb_array_elements(coalesce(s.data -> 'program', '[]'::jsonb)) it
    where s.date = d and it ->> 'category' = 'prowadzenie' and coalesce(trim(it ->> 'person'), '') <> '' limit 1;
  perform inbox_add(array(select p.id from people p where p.status = 'active' and p.id <> auth.uid()
      and ('organizator' = any (p.roles) or (host is not null and lower(trim(p.name)) = host))),
    'Prośba o ogłoszenie (' || to_char(d, 'DD.MM') || ')', left(trim(t), 120) || ' — od: ' || who, './do-ogloszenia');
  return rid;
end $$;
revoke all on function public.stage_req_add(date, text) from public, anon;
grant execute on function public.stage_req_add(date, text) to authenticated;

-- lista od dnia „since” (domyślnie dziś): prośby z autorem i kto odhaczył
create or replace function public.stage_req_list(since date default current_date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_active() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'date', r.service_date, 'text', r.text, 'done', r.done, 'doneAt', r.done_at, 'created', r.created,
      'mine', r.person = auth.uid(), 'canDelete', r.person = auth.uid() or has_flag('edit'),
      'author', coalesce(nullif(a.name, ''), split_part(a.email, '@', 1), ''),
      'doneBy', coalesce(nullif(b.name, ''), split_part(b.email, '@', 1), '')) order by r.service_date, r.created)
    from stage_requests r left join people a on a.id = r.person left join people b on b.id = r.done_by
    where r.service_date >= coalesce(since, current_date)), '[]'::jsonb);
end $$;
revoke all on function public.stage_req_list(date) from public, anon;
grant execute on function public.stage_req_list(date) to authenticated;

create or replace function public.stage_req_mark(rid bigint, on_ boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_active() then raise exception 'Tylko zatwierdzeni członkowie.'; end if;
  update stage_requests set done = coalesce(on_, false), done_by = case when on_ then auth.uid() end, done_at = case when on_ then now() end where id = rid;
end $$;
revoke all on function public.stage_req_mark(bigint, boolean) from public, anon;
grant execute on function public.stage_req_mark(bigint, boolean) to authenticated;

create or replace function public.stage_req_delete(rid bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from stage_requests where id = rid and (person = auth.uid() or has_flag('edit'));
  if not found then raise exception 'Usunąć może autor albo osoba z prawem edycji.'; end if;
end $$;
revoke all on function public.stage_req_delete(bigint) from public, anon;
grant execute on function public.stage_req_delete(bigint) to authenticated;
