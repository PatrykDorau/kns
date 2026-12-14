-- Tygodnie tematyczne (moduł „tygodnie”): dzień, tydzień albo miesiąc z jednym tematem, np. tydzień postu i modlitwy.
-- Organizator (edycja treści, rada, administrator) ustala daty, temat na każdy dzień i to, na co się zapisujemy
-- (np. „Modlitwa”, „Post”) — albo godziny dyżurów modlitewnych. Członkowie zapisują się imiennie na wybrane dni i dodają
-- intencje (mogą bez podpisu). Dostęp: module_ok('tygodnie').
-- Grupki domowe: opis „dla kogo”, link do grupy WhatsApp (tylko dla uczestników), kilku prowadzących od razu i wiadomość do grupki.
-- Uruchamiać po grupki.sql i sprawozdania-rady.sql (module_ok). Można wielokrotnie.

create table if not exists public.theme_times (
  id bigint generated always as identity primary key,
  title text not null check (length(title) between 2 and 80),
  about text not null default '' check (length(about) <= 3000),
  starts date not null,
  ends date not null,
  days jsonb not null default '{}'::jsonb,      -- { "2027-01-11": "temat dnia" }
  acts text[] not null default '{}',            -- na co się zapisujemy (na cały dzień)
  hours boolean not null default false,         -- także dyżury godzinne
  hfrom int not null default 6,
  hto int not null default 22,                  -- godzina końca (bez niej)
  author uuid references public.people(id) on delete set null,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check (ends >= starts and ends - starts <= 61),
  check (hfrom >= 0 and hto <= 24 and hto > hfrom)
);
create table if not exists public.theme_signups (
  theme_id bigint not null references public.theme_times(id) on delete cascade,
  day date not null,
  slot text not null,                           -- nazwa z „acts” albo godzina „h06”
  person uuid not null references public.people(id) on delete cascade,
  created timestamptz not null default now(),
  primary key (theme_id, day, slot, person)
);
create table if not exists public.theme_intentions (
  id bigint generated always as identity primary key,
  theme_id bigint not null references public.theme_times(id) on delete cascade,
  day date,                                     -- null — na cały czas
  text text not null check (length(text) between 3 and 1000),
  anon boolean not null default false,
  org boolean not null default false,           -- intencja organizatora
  person uuid references public.people(id) on delete cascade,
  created timestamptz not null default now()
);
create index if not exists theme_signups_person on public.theme_signups (person);
create index if not exists theme_intentions_theme on public.theme_intentions (theme_id);
create index if not exists theme_intentions_person on public.theme_intentions (person);
create index if not exists theme_times_author on public.theme_times (author);
alter table public.theme_times enable row level security;
alter table public.theme_signups enable row level security;
alter table public.theme_intentions enable row level security;
revoke all on public.theme_times, public.theme_signups, public.theme_intentions from public, anon, authenticated;

create or replace function public.theme_today() returns date
language sql stable set search_path to 'public' as $$ select (now() at time zone 'Europe/Warsaw')::date $$;

create or replace function public.theme_can() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select module_ok('tygodnie') and (has_flag('edit') or has_flag('council') or has_flag('manage'))
$$;

-- czy na to można się zapisać (po zmianie ustawień stare zapisy zostają w bazie, ale ich nie widać)
create or replace function public.theme_slot_ok(t public.theme_times, d date, sl text) returns boolean
language sql immutable set search_path to 'public' as $$
  select d between t.starts and t.ends and (sl = any (t.acts)
    or (t.hours and sl ~ '^h\d\d$' and substr(sl, 2)::int >= t.hfrom and substr(sl, 2)::int < t.hto))
$$;

create or replace function public.theme_board() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_active() or not module_ok('tygodnie') then raise exception 'Nie masz dostępu do tygodni tematycznych.'; end if;
  return jsonb_build_object('can', theme_can(), 'today', theme_today(), 'list', coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', t.title, 'about', t.about, 'starts', t.starts, 'ends', t.ends, 'days', t.days, 'acts', to_jsonb(t.acts),
      'hours', t.hours, 'hfrom', t.hfrom, 'hto', t.hto,
      'author', (select coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)) from people p where p.id = t.author),
      'signups', coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'slot', s.slot, 'mine', s.person = auth.uid(),
            'name', coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))) order by s.created)
          from theme_signups s join people p on p.id = s.person and p.status = 'active'
          where s.theme_id = t.id and theme_slot_ok(t, s.day, s.slot)), '[]'::jsonb),
      'intentions', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'day', i.day, 'text', i.text, 'org', i.org, 'mine', coalesce(i.person = auth.uid(), false),
            'name', case when i.anon then '' else coalesce((select coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)) from people p where p.id = i.person), '') end) order by i.org desc, i.created)
          from theme_intentions i where i.theme_id = t.id and (i.day is null or i.day between t.starts and t.ends)), '[]'::jsonb)
    ) order by t.starts, t.id)
    from theme_times t where t.ends > theme_today() - 120), '[]'::jsonb));
end $$;

-- v: { title, about, starts, ends, days, acts, hours, hfrom, hto }
create or replace function public.theme_save(tid bigint, v jsonb, notify boolean default false) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare nid bigint; a date; b date; ac text[]; dd jsonb; h1 int; h2 int; hrs boolean := coalesce((v ->> 'hours')::boolean, false); ttl text := left(btrim(coalesce(v ->> 'title', '')), 80);
begin
  if not theme_can() then raise exception 'Tydzień tematyczny dodaje organizator albo rada zboru.'; end if;
  if length(ttl) < 2 then raise exception 'Wpisz temat, np. „Tydzień postu i modlitwy”.'; end if;
  a := nullif(v ->> 'starts', '')::date; b := nullif(v ->> 'ends', '')::date;
  if a is null or b is null then raise exception 'Wybierz pierwszy i ostatni dzień.'; end if;
  if b < a then raise exception 'Ostatni dzień musi być po pierwszym.'; end if;
  if b - a > 61 then raise exception 'Najwyżej dwa miesiące.'; end if;
  select coalesce(array_agg(x order by o), '{}') into ac from (
    select distinct on (lower(x)) x, o from (select left(btrim(e), 40) x, o from jsonb_array_elements_text(case when jsonb_typeof(v -> 'acts') = 'array' then v -> 'acts' else '[]'::jsonb end) with ordinality u(e, o)) q
    where x <> '' and x !~ '^h\d\d$' order by lower(x), o) s;
  if cardinality(ac) > 8 then raise exception 'Najwyżej 8 rzeczy do zapisania się.'; end if;
  if cardinality(ac) = 0 and not hrs then raise exception 'Dodaj, na co można się zapisać, albo włącz dyżury godzinne.'; end if;
  h1 := greatest(0, least(23, coalesce((v ->> 'hfrom')::int, 6))); h2 := greatest(1, least(24, coalesce((v ->> 'hto')::int, 22)));
  if h2 <= h1 then raise exception 'Godzina końca dyżurów musi być późniejsza niż początku.'; end if;
  select coalesce(jsonb_object_agg(k, left(btrim(x), 300)), '{}'::jsonb) into dd
    from jsonb_each_text(case when jsonb_typeof(v -> 'days') = 'object' then v -> 'days' else '{}'::jsonb end) e(k, x)
    where btrim(coalesce(x, '')) <> '' and k ~ '^\d{4}-\d\d-\d\d$' and k::date between a and b;
  if tid is null then
    insert into theme_times (title, about, starts, ends, days, acts, hours, hfrom, hto, author)
    values (ttl, left(btrim(coalesce(v ->> 'about', '')), 3000), a, b, dd, ac, hrs, h1, h2, auth.uid()) returning id into nid;
  else
    update theme_times set title = ttl, about = left(btrim(coalesce(v ->> 'about', '')), 3000), starts = a, ends = b, days = dd, acts = ac, hours = hrs, hfrom = h1, hto = h2, updated = now()
    where id = tid returning id into nid;
    if nid is null then raise exception 'Nie ma takiego tygodnia.'; end if;
  end if;
  if coalesce(notify, false) then
    perform inbox_add(array(select p.id from people p where p.status = 'active' and p.id <> auth.uid() and module_ok_for('tygodnie', p.id)),
      ttl || ' — ' || to_char(a, 'DD.MM') || case when b > a then '–' || to_char(b, 'DD.MM') else '' end, 'Zapisz się na wybrane dni i dodaj intencję.', './tygodnie');
  end if;
  return nid;
end $$;

create or replace function public.theme_delete(tid bigint) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not theme_can() then raise exception 'Brak uprawnień.'; end if;
  delete from theme_times where id = tid;
end $$;

-- zapis albo rezygnacja, na jeden dzień lub kilka naraz (minione dni — pomijane)
create or replace function public.theme_sign(tid bigint, ds date[], sl text, joining boolean) returns int
language plpgsql security definer set search_path to 'public' as $$
declare t theme_times; n int;
begin
  if not is_active() or not module_ok('tygodnie') then raise exception 'Nie masz dostępu do tygodni tematycznych.'; end if;
  select * into t from theme_times where id = tid;
  if t.id is null then raise exception 'Nie ma takiego tygodnia.'; end if;
  if joining then
    insert into theme_signups (theme_id, day, slot, person)
      select distinct tid, d, sl, auth.uid() from unnest(ds) d where d >= theme_today() and theme_slot_ok(t, d, sl) on conflict do nothing;
  else
    delete from theme_signups where theme_id = tid and slot = sl and person = auth.uid() and day = any (ds) and day >= theme_today();
  end if;
  get diagnostics n = row_count;
  if n = 0 and not exists (select 1 from unnest(ds) d where d >= theme_today()) then raise exception 'Ten dzień już minął.'; end if;
  return n;
end $$;

create or replace function public.theme_intention_add(tid bigint, d date, t text, hide boolean default false, as_org boolean default false) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare nid bigint; th theme_times;
begin
  if not is_active() or not module_ok('tygodnie') then raise exception 'Nie masz dostępu do tygodni tematycznych.'; end if;
  select * into th from theme_times where id = tid;
  if th.id is null then raise exception 'Nie ma takiego tygodnia.'; end if;
  if d is not null and d not between th.starts and th.ends then raise exception 'Tego dnia nie ma w planie.'; end if;
  t := btrim(coalesce(t, ''));
  if length(t) < 3 then raise exception 'Napisz intencję.'; end if;
  if length(t) > 1000 then raise exception 'Intencja może mieć najwyżej 1000 znaków.'; end if;
  if (select count(*) from theme_intentions where theme_id = tid and person = auth.uid()) >= 60 then raise exception 'Masz tu już 60 intencji.'; end if;
  insert into theme_intentions (theme_id, day, text, anon, org, person)
  values (tid, d, t, coalesce(hide, false), coalesce(as_org, false) and theme_can(), auth.uid()) returning id into nid;
  return nid;
end $$;

create or replace function public.theme_intention_delete(iid bigint) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  delete from theme_intentions where id = iid and is_active() and (person = auth.uid() or theme_can());
  if not found then raise exception 'Intencję może usunąć jej autor albo organizator.'; end if;
end $$;

revoke all on function public.theme_today(), public.theme_can(), public.theme_slot_ok(public.theme_times, date, text), public.theme_board(), public.theme_save(bigint, jsonb, boolean),
  public.theme_delete(bigint), public.theme_sign(bigint, date[], text, boolean), public.theme_intention_add(bigint, date, text, boolean, boolean), public.theme_intention_delete(bigint) from public, anon, authenticated;
grant execute on function public.theme_board(), public.theme_save(bigint, jsonb, boolean), public.theme_delete(bigint), public.theme_sign(bigint, date[], text, boolean),
  public.theme_intention_add(bigint, date, text, boolean, boolean), public.theme_intention_delete(bigint) to authenticated;

/* ---------- grupki domowe: osobny moduł „grupki” ---------- */
alter table public.kns_groups add column if not exists about text not null default '';
alter table public.kns_groups add column if not exists link text not null default '';

create or replace function public.kns_groups_load() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_active() or not module_ok('grupki') then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'area', g.area, 'place', g.place, 'day', g.day, 'time', g.time, 'about', g.about,
      'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))) order by array_position(g.leaders, p.id))
                  from people p where p.id = any (g.leaders) and p.status = 'active'), '[]'::jsonb),
      'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))) order by lower(coalesce(nullif(p.name, ''), p.email)))
                  from people p where p.status = 'active' and lower(p.grupa) = lower(g.name)), '[]'::jsonb),
      'lead', auth.uid() = any (g.leaders), 'can', kns_group_can(g), 'mine', me.mine,
      'link', case when me.mine or kns_group_can(g) then g.link else '' end
    ) order by lower(g.name))
    from kns_groups g cross join lateral (select exists (select 1 from people p where p.id = auth.uid() and lower(p.grupa) = lower(g.name)) as mine) me), '[]'::jsonb);
end $$;

-- ab, ln puste (null) — bez zmian; administrator może od razu wskazać prowadzących (ldrs), zamiast prowadzić sam
drop function if exists public.kns_group_save(text, text, text, text, text, text, uuid[]);
create or replace function public.kns_group_save(gid text, nm text, ar text, pl text, dy text, tm text, ldrs uuid[], ab text default null, ln text default null) returns text
language plpgsql security definer set search_path = public as $$
declare g kns_groups; ls uuid[];
begin
  if not is_active() or not module_ok('grupki') then raise exception 'Tylko dla członków.'; end if;
  nm := left(trim(coalesce(nm, '')), 60); ln := btrim(ln);
  if length(nm) < 2 then raise exception 'Wpisz nazwę grupki.'; end if;
  if coalesce(ar, '') !~ '^(pz|gm):.{2,60}$' then raise exception 'Wybierz osiedle albo gminę.'; end if;
  if coalesce(ln, '') <> '' and (ln !~ '^https://[^\s]{4,}$' or length(ln) > 500) then raise exception 'Link do grupy musi zaczynać się od https://'; end if;
  if exists (select 1 from kns_groups where lower(name) = lower(nm) and id <> coalesce(gid, '')) then raise exception 'Grupka o tej nazwie już jest.'; end if;
  if coalesce(gid, '') <> '' then
    select * into g from kns_groups where id = gid;
    if g.id is null then raise exception 'Nie ma takiej grupki.'; end if;
    if not kns_group_can(g) then raise exception 'Grupkę zmieniają jej prowadzący.'; end if;
  elsif not has_flag('manage') then ldrs := array[auth.uid()];
  end if;
  -- prowadzący: tylko aktywni członkowie, bez powtórzeń; co najmniej jeden
  select coalesce(array_agg(x order by o), '{}') into ls from (
    select distinct on (x) x, o from unnest(coalesce(ldrs, g.leaders, array[auth.uid()])) with ordinality u(x, o)
    where exists (select 1 from people p where p.id = x and p.status = 'active') order by x, o) s;
  if cardinality(ls) = 0 then raise exception 'Grupka musi mieć prowadzącego.'; end if;
  if g.id is null then
    insert into kns_groups (name, area, place, day, time, about, link, leaders)
    values (nm, ar, left(trim(coalesce(pl, '')), 80), left(trim(coalesce(dy, '')), 40), left(trim(coalesce(tm, '')), 20), left(btrim(coalesce(ab, '')), 600), coalesce(ln, ''), ls)
    returning id into gid;
  else
    update kns_groups set name = nm, area = ar, place = left(trim(coalesce(pl, '')), 80), day = left(trim(coalesce(dy, '')), 40), time = left(trim(coalesce(tm, '')), 20),
      about = coalesce(left(btrim(ab), 600), about), link = coalesce(ln, link), leaders = ls, updated = now() where id = gid;
    -- zmiana nazwy: uczestnicy zostają w grupce
    if lower(g.name) <> lower(nm) then update people set grupa = nm where lower(grupa) = lower(g.name); end if;
  end if;
  -- nowy prowadzący chodzi do swojej grupki: zakładający zawsze, wskazani — gdy nie mają innej
  update people p set grupa = nm where p.id = any (ls) and not (p.id = any (coalesce(g.leaders, '{}')))
    and (p.grupa = '' or (g.id is null and p.id = auth.uid()) or not exists (select 1 from kns_groups k where lower(k.name) = lower(p.grupa)));
  return gid;
end $$;

-- wiadomość prowadzącego do uczestników grupki (dzwonek i telefon)
create or replace function public.kns_group_message(gid text, t text) returns int
language plpgsql security definer set search_path = public as $$
declare g kns_groups; ids uuid[];
begin
  select * into g from kns_groups where id = gid;
  if g.id is null then raise exception 'Nie ma takiej grupki.'; end if;
  if not module_ok('grupki') or not kns_group_can(g) then raise exception 'Do grupki pisze jej prowadzący.'; end if;
  t := btrim(coalesce(t, ''));
  if length(t) < 2 then raise exception 'Napisz wiadomość.'; end if;
  ids := array(select p.id from people p where p.status = 'active' and p.id <> auth.uid() and (lower(p.grupa) = lower(g.name) or p.id = any (g.leaders)));
  if cardinality(ids) = 0 then raise exception 'W grupce nie ma jeszcze nikogo poza Tobą.'; end if;
  perform inbox_add(ids, 'Grupka ' || g.name, left(t, 500), './grupki');
  return cardinality(ids);
end $$;

revoke all on function public.kns_groups_load(), public.kns_group_save(text, text, text, text, text, text, uuid[], text, text), public.kns_group_message(text, text) from public, anon;
grant execute on function public.kns_groups_load(), public.kns_group_save(text, text, text, text, text, text, uuid[], text, text), public.kns_group_message(text, text) to authenticated;

-- powiadomienia obu modułów (wyciszanie w Administracji)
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
    when u like './tygodnie%' then 'tygodnie'
    when u like './grupki%' then 'grupki'
    else 'msg'
  end
$$;
