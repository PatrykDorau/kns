-- Prośby o ogłoszenie na nabożeństwie (#112): członek wpisuje, co prowadzący ma ogłosić (np. „Szlachetna Paczka — zbiórka
-- do 10.12”) i na które nabożeństwo. Prośba członka czeka na zatwierdzenie przez prowadzącego (albo administratora);
-- prowadzący widzi listę na dany dzień, dodaje do niej też ogłoszenia z aplikacji i odhacza ogłoszone (kto i kiedy).
-- Prowadzący = dostęp do modułu „stage” (Administracja → Moduły: role, służby albo konkretne osoby; domyślnie role
-- „Prowadzący nabożeństwa” i „Organizator nabożeństw”) albo administrator. Członek widzi tylko swoje prośby i ich stan.
-- Powiadomienia: nowa prośba → prowadzący; decyzja → autor. Dostęp tylko przez funkcje. Uruchamiać po skrzynka.sql
-- i role-moduly.sql. Można wielokrotnie.

insert into public.ranks (id, name, can_edit, council, protocols, manage, sort, builtin)
values ('prowadzacy', 'Prowadzący nabożeństwa', false, false, false, false, 3, true)
on conflict (id) do update set builtin = true;

-- domyślny dostęp do zakładki prowadzącego (gdy administrator jeszcze nic nie ustawił)
insert into public.site_settings (key, value) values ('moduly', '{}'::jsonb) on conflict (key) do nothing;
update public.site_settings set value = jsonb_set(value, '{ranks}', coalesce(value -> 'ranks', '{}'::jsonb) || '{"stage": ["prowadzacy", "organizator"]}'::jsonb)
where key = 'moduly' and not coalesce(value -> 'ranks', '{}'::jsonb) ? 'stage' and not coalesce(value -> 'only', '{}'::jsonb) ? 'stage'
  and not coalesce(value -> 'people', '{}'::jsonb) ? 'stage' and not coalesce(value -> 'stageInit', 'false'::jsonb) = 'true'::jsonb;
update public.site_settings set value = value || '{"stageInit": true}'::jsonb where key = 'moduly';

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
-- stan: pending (czeka na prowadzącego), approved (na liście), rejected (odrzucona); istniejące — zatwierdzone
alter table public.stage_requests add column if not exists status text not null default 'approved';
alter table public.stage_requests alter column status set default 'pending';
do $$ begin
  alter table public.stage_requests add constraint stage_requests_status check (status in ('pending', 'approved', 'rejected'));
exception when duplicate_object then null; end $$;
alter table public.stage_requests add column if not exists ann_id text;             -- dodane z ogłoszenia w aplikacji
alter table public.stage_requests add column if not exists reviewed_by uuid references public.people (id) on delete set null;
create index if not exists stage_requests_date on public.stage_requests (service_date);
alter table public.stage_requests enable row level security;
revoke all on public.stage_requests from anon, authenticated;

-- czy osoba jest prowadzącym (dostęp do modułu „stage”): administrator, wyłączony moduł — nikt poza nim,
-- bez ograniczeń — każdy zatwierdzony członek, z ograniczeniami — rola, służba albo imiennie
create or replace function public.stage_host(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with m as (select coalesce((select value from site_settings where key = 'moduly'), '{}'::jsonb) v),
  me as (select * from people where id = pid and status = 'active')
  select exists (select 1 from me) and (
    exists (select 1 from me join ranks r on r.id = any (me.roles) where r.manage)
    or (not coalesce((select v -> 'off' from m), '[]'::jsonb) ? 'stage' and (
      (jsonb_array_length(coalesce((select v -> 'ranks' -> 'stage' from m), '[]'::jsonb)) = 0
        and jsonb_array_length(coalesce((select v -> 'only' -> 'stage' from m), '[]'::jsonb)) = 0
        and not exists (select 1 from module_people where module = 'stage'))
      or exists (select 1 from me, m where me.roles && array(select jsonb_array_elements_text(coalesce(m.v -> 'ranks' -> 'stage', '[]'::jsonb))))
      or exists (select 1 from module_people where module = 'stage' and person = pid)
      or exists (select 1 from ministry_members mm, m where mm.person = pid and mm.status = 'active'
                   and mm.ministry_id in (select jsonb_array_elements_text(coalesce(m.v -> 'only' -> 'stage', '[]'::jsonb)))))))
$$;
revoke all on function public.stage_host(uuid) from public, anon, authenticated;

create or replace function public.is_stage_host() returns boolean
language sql stable security definer set search_path = public as $$ select stage_host(auth.uid()) $$;
revoke all on function public.is_stage_host() from public, anon;
grant execute on function public.is_stage_host() to authenticated;

drop function if exists public.stage_req_add(date, text);
-- t — treść prośby; ann — id ogłoszenia z aplikacji (wtedy treść = jego tytuł, gdy t puste)
create or replace function public.stage_req_add(d date, t text, ann text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare rid bigint; who text; host boolean := is_stage_host(); body text := trim(coalesce(t, ''));
begin
  if not is_active() then raise exception 'Tylko zatwierdzeni członkowie mogą prosić o ogłoszenie.'; end if;
  if ann is not null then
    if not exists (select 1 from announcements a where a.id = ann and (a.audience <> 'council' or has_flag('council'))) then
      raise exception 'Nie ma takiego ogłoszenia.'; end if;
    if body = '' then select trim(coalesce(a.data ->> 'title', '')) into body from announcements a where a.id = ann; end if;
  end if;
  if body = '' then raise exception 'Wpisz, co ogłosić.'; end if;
  if d is null or d < current_date or d > current_date + 120 then raise exception 'Wybierz nabożeństwo (dziś albo później).'; end if;
  if ann is not null and exists (select 1 from stage_requests where service_date = d and ann_id = ann and status <> 'rejected') then
    raise exception 'To ogłoszenie jest już na liście tego nabożeństwa.'; end if;
  if (select count(*) from stage_requests where person = auth.uid() and created > now() - interval '1 hour') >= 20 then
    raise exception 'Za dużo próśb naraz — spróbuj za chwilę.'; end if;
  insert into stage_requests (person, service_date, text, ann_id, status, reviewed_by)
  values (auth.uid(), d, left(body, 1000), ann, case when host then 'approved' else 'pending' end, case when host then auth.uid() end)
  returning id into rid;
  if not host then
    select coalesce(nullif(name, ''), split_part(email, '@', 1)) into who from people where id = auth.uid();
    perform inbox_add(array(select p.id from people p where p.status = 'active' and p.id <> auth.uid() and stage_host(p.id)),
      'Do zatwierdzenia: prośba o ogłoszenie (' || to_char(d, 'DD.MM') || ')', left(body, 120) || ' — od: ' || who, './do-ogloszenia');
  end if;
  return rid;
end $$;
revoke all on function public.stage_req_add(date, text, text) from public, anon;
grant execute on function public.stage_req_add(date, text, text) to authenticated;

-- lista od dnia „since” (domyślnie dziś): prowadzący — wszystkie, członek — tylko swoje (z ich stanem)
drop function if exists public.stage_req_list(date);
create or replace function public.stage_req_list(since date default current_date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare host boolean := is_stage_host();
begin
  if not is_active() then return jsonb_build_object('host', false, 'list', '[]'::jsonb); end if;
  return jsonb_build_object('host', host, 'list', coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'date', r.service_date, 'text', r.text, 'status', r.status, 'annId', r.ann_id,
      'done', r.done, 'doneAt', r.done_at, 'created', r.created,
      'mine', r.person = auth.uid(), 'canDelete', r.person = auth.uid() or host,
      'author', coalesce(nullif(a.name, ''), split_part(a.email, '@', 1), ''),
      'doneBy', coalesce(nullif(b.name, ''), split_part(b.email, '@', 1), '')) order by r.service_date, r.created)
    from stage_requests r left join people a on a.id = r.person left join people b on b.id = r.done_by
    where r.service_date >= coalesce(since, current_date) and (host or r.person = auth.uid())), '[]'::jsonb));
end $$;
revoke all on function public.stage_req_list(date) from public, anon;
grant execute on function public.stage_req_list(date) to authenticated;

-- decyzja prowadzącego: zatwierdź (opcjonalnie z poprawioną treścią) albo odrzuć; autor dostaje powiadomienie
create or replace function public.stage_req_review(rid bigint, ok boolean, t text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r stage_requests;
begin
  if not is_stage_host() then raise exception 'Prośby zatwierdza prowadzący nabożeństwo albo administrator.'; end if;
  update stage_requests set status = case when ok then 'approved' else 'rejected' end, reviewed_by = auth.uid(),
    text = case when ok and nullif(trim(coalesce(t, '')), '') is not null then left(trim(t), 1000) else text end
  where id = rid returning * into r;
  if r.id is null then raise exception 'Nie ma takiej prośby.'; end if;
  if r.person is not null and r.person <> auth.uid() then
    perform inbox_add(array[r.person],
      case when ok then 'Prośba o ogłoszenie przyjęta (' || to_char(r.service_date, 'DD.MM') || ')'
           else 'Prośba o ogłoszenie odrzucona (' || to_char(r.service_date, 'DD.MM') || ')' end,
      left(r.text, 120), './do-ogloszenia');
  end if;
end $$;
revoke all on function public.stage_req_review(bigint, boolean, text) from public, anon;
grant execute on function public.stage_req_review(bigint, boolean, text) to authenticated;

create or replace function public.stage_req_mark(rid bigint, on_ boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_stage_host() then raise exception 'Odhacza prowadzący nabożeństwo.'; end if;
  update stage_requests set done = coalesce(on_, false), done_by = case when on_ then auth.uid() end, done_at = case when on_ then now() end
  where id = rid and status = 'approved';
  if not found then raise exception 'Najpierw zatwierdź tę prośbę.'; end if;
end $$;
revoke all on function public.stage_req_mark(bigint, boolean) from public, anon;
grant execute on function public.stage_req_mark(bigint, boolean) to authenticated;

create or replace function public.stage_req_delete(rid bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from stage_requests where id = rid and (person = auth.uid() or is_stage_host());
  if not found then raise exception 'Usunąć może autor albo prowadzący.'; end if;
end $$;
revoke all on function public.stage_req_delete(bigint) from public, anon;
grant execute on function public.stage_req_delete(bigint) to authenticated;
