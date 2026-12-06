-- Sprawozdania rady zboru: co tydzień lista tematów, którymi zajmowała się rada (temat + ustalenia).
-- Piszą: rada (flaga council) i administratorzy. Czytają: osoby z dostępem do modułu „sprawozdania” (Administracja → Moduły;
-- bez ograniczeń — wszyscy zatwierdzeni członkowie). Dostęp sprawdza baza (module_ok_for), nie tylko aplikacja.

create or replace function public.module_ok_for(mod text, who uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  with me as (
    select p.id, p.roles, exists (select 1 from ranks r where r.id = any (p.roles) and r.manage) as mgr
    from people p where p.id = who and p.status = 'active'),
  s as (select coalesce((select value from site_settings where key = 'moduly'), '{}'::jsonb) as v)
  select coalesce((select case
    when me.mgr then true
    when coalesce(jsonb_typeof(s.v->'off') = 'array' and (s.v->'off') ? mod, false) then false
    when coalesce(jsonb_array_length(case when jsonb_typeof(s.v->'only'->mod) = 'array' then s.v->'only'->mod end), 0) = 0
     and coalesce(jsonb_array_length(case when jsonb_typeof(s.v->'ranks'->mod) = 'array' then s.v->'ranks'->mod end), 0) = 0
     and not exists (select 1 from module_people mp where mp.module = mod) then true
    else exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(s.v->'only'->mod) = 'array' then s.v->'only'->mod else '[]'::jsonb end) m(id)
                 where exists (select 1 from ministry_members mm where mm.ministry_id = m.id and mm.person = me.id and mm.status = 'active')
                    or exists (select 1 from ministries mi where mi.id = m.id and me.id::text = any (mi.leader_ids::text[])))
      or exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(s.v->'ranks'->mod) = 'array' then s.v->'ranks'->mod else '[]'::jsonb end) r(id) where r.id = any (me.roles))
      or exists (select 1 from module_people mp where mp.module = mod and mp.person = me.id)
    end from me, s), false)
$$;
create or replace function public.module_ok(mod text)
returns boolean language sql stable security definer set search_path to 'public' as $$ select module_ok_for(mod, auth.uid()) $$;

create table if not exists public.council_reports (
  id bigint generated always as identity primary key,
  week date not null,                      -- poniedziałek tygodnia
  items jsonb not null default '[]'::jsonb, -- [{ "t": temat, "d": ustalenia / opis }]
  note text not null default '',           -- uwagi na koniec (np. prośba o modlitwę)
  published boolean not null default false,
  published_at timestamptz,
  author uuid references public.people(id) on delete set null,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);
create index if not exists council_reports_week on public.council_reports (week desc);
alter table public.council_reports enable row level security;
revoke all on public.council_reports from public, anon, authenticated;

create or replace function public.council_writer()
returns boolean language sql stable security definer set search_path to 'public' as $$ select has_flag('council') or has_flag('manage') $$;

create or replace function public.council_reports_list()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare w boolean := council_writer();
begin
  if not w and not module_ok('sprawozdania') then raise exception 'Sprawozdania rady widzą osoby, którym administrator dał dostęp.'; end if;
  return jsonb_build_object('can', w, 'list', coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id, 'week', c.week, 'items', c.items, 'note', c.note, 'published', c.published, 'publishedAt', c.published_at, 'updated', c.updated,
      'author', (select coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)) from people p where p.id = c.author)
    ) order by c.week desc, c.id desc)
    from council_reports c where (c.published or w) and c.week > current_date - interval '3 years'), '[]'::jsonb));
end $$;

create or replace function public.council_report_save(rid bigint, wk date, its jsonb, nt text, pub boolean, notify boolean default true)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare nid bigint; was boolean := false; clean jsonb; readers uuid[]; mon date; topics text;
begin
  if not council_writer() then raise exception 'Sprawozdania piszą członkowie rady zboru i administratorzy.'; end if;
  if wk is null then raise exception 'Wybierz tydzień.'; end if;
  mon := date_trunc('week', wk)::date;
  if jsonb_typeof(its) is distinct from 'array' then its := '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('t', left(btrim(coalesce(x->>'t', '')), 200), 'd', left(btrim(coalesce(x->>'d', '')), 4000))), '[]'::jsonb)
    into clean from jsonb_array_elements(its) x where btrim(coalesce(x->>'t', '')) <> '' or btrim(coalesce(x->>'d', '')) <> '';
  if jsonb_array_length(clean) > 40 then raise exception 'Najwyżej 40 tematów w jednym sprawozdaniu.'; end if;
  if coalesce(pub, false) and jsonb_array_length(clean) = 0 then raise exception 'Dodaj przynajmniej jeden temat.'; end if;
  nt := left(btrim(coalesce(nt, '')), 2000);
  if rid is null then
    insert into council_reports (week, items, note, published, published_at, author)
    values (mon, clean, nt, coalesce(pub, false), case when pub then now() end, auth.uid()) returning id into nid;
  else
    select published into was from council_reports where id = rid for update;
    if not found then raise exception 'Nie ma takiego sprawozdania.'; end if;
    update council_reports set week = mon, items = clean, note = nt, published = coalesce(pub, false),
      published_at = case when pub and not was then now() when pub then published_at end, updated = now()
    where id = rid returning id into nid;
  end if;
  -- powiadomienie przy pierwszym opublikowaniu: każdy, kto ma dostęp do modułu
  if coalesce(pub, false) and not was and coalesce(notify, true) then
    readers := array(select p.id from people p where p.status = 'active' and module_ok_for('sprawozdania', p.id));
    select string_agg(x->>'t', ' · ') into topics from jsonb_array_elements(clean) x where btrim(x->>'t') <> '';
    perform inbox_add(readers, 'Sprawozdanie rady — tydzień od ' || to_char(mon, 'DD.MM'), coalesce(topics, ''), './sprawozdania');
  end if;
  return nid;
end $$;

create or replace function public.council_report_delete(rid bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not council_writer() then raise exception 'Sprawozdania usuwają członkowie rady zboru i administratorzy.'; end if;
  delete from council_reports where id = rid;
end $$;

-- powiadomienia z sprawozdań należą do modułu (wyciszanie w Administracji)
create or replace function public.inbox_module(u text, t text)
returns text language sql immutable as $$
  select case
    when u like './?sluzby%' and (t like 'Zaproszenie do służby:%' or t like 'W niedzielę służysz:%' or t like 'Czekamy na odpowiedź:%'
      or t like 'Grafik:%' or t ~ ' nie może \d\d\.\d\d$') then 'grafik'
    when u like './?sluzby%' then 'serve'
    when u like './?wydarzenie=%' then 'cal'
    when u like './glosowania%' then 'votes'
    when u like './?asb=%' then 'asb'
    when u like './cele%' then 'goals'
    when u like './?ogloszenie=%' then 'anns'
    when u like './?wydawka=%' then 'gifts'
    when u like './ankiety%' then 'surveys'
    when u like './zadania%' then 'zadania'
    when u like './modlitwa%' then 'pray'
    when u like './dzieci%' then 'dzieci'
    when u like './zgloszenia%' then 'bugs'
    when u like './sprawozdania%' then 'sprawozdania'
    else 'msg'
  end
$$;

revoke all on function public.module_ok_for(text, uuid) from public, anon, authenticated;
revoke all on function public.module_ok(text) from public, anon;
revoke all on function public.council_writer() from public, anon;
revoke all on function public.council_reports_list() from public, anon;
revoke all on function public.council_report_save(bigint, date, jsonb, text, boolean, boolean) from public, anon;
revoke all on function public.council_report_delete(bigint) from public, anon;
grant execute on function public.module_ok(text), public.council_writer(), public.council_reports_list(),
  public.council_report_save(bigint, date, jsonb, text, boolean, boolean), public.council_report_delete(bigint) to authenticated;
