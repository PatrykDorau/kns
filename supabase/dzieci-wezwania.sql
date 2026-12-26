-- Wezwanie rodzica na rzutniku (moduł Kids Club + aplikacja na komputer): każde zameldowane dziecko dostaje dziś jawny numer
-- (1, 2, 3… — rodzeństwo wspólny; kod odbioru zostaje tajny), nauczyciel Kids Club wzywa rodzica numerem („Wezwij” przy dziecku
-- albo wpisany numer — np. z papierowych naklejek). Komputer z rzutnikiem co kilka sekund pobiera wezwania: osoba przy rzutniku
-- dostaje wyraźne powiadomienie i sama decyduje, czy i gdzie pokazać nakładkę (tylko na rzutniku, nie na streamie) —
-- shown: pokazane na ekranie (nauczyciel to widzi). Rodzic dostaje też powiadomienie w aplikacji.
-- Wezwanie znika po wydaniu dziecka, po „Zdejmij” albo samo po 20 minutach. Uruchamiać po dzieci.sql (można ponownie).
alter table public.kid_checkins add column if not exists num int;
create table if not exists public.kid_calls (
  id bigserial primary key,
  day date not null default ((now() at time zone 'Europe/Warsaw')::date),
  num text not null check (num ~ '^[0-9A-Za-z]{1,6}$'),
  room text not null default '',
  created timestamptz not null default now(),
  created_by uuid default auth.uid(),
  cleared timestamptz
);
alter table public.kid_calls add column if not exists shown timestamptz;
alter table public.kid_calls enable row level security;
revoke all on public.kid_calls from anon, authenticated;

-- meldunek: jak w dzieci.sql, do tego numer dnia (wspólny dla rodzeństwa)
create or replace function public.kid_checkin(kid_ids text[], r text) returns text
language plpgsql security definer set search_path = public as $$
declare c text; n int; rooms text[] := (select rooms from kids_settings where id = 1);
begin
  if not is_active() then raise exception 'Meldowanie jest dla zatwierdzonych członków.'; end if;
  if coalesce(cardinality(kid_ids), 0) = 0 then raise exception 'Zaznacz dziecko.'; end if;
  if exists (select 1 from unnest(kid_ids) x where not exists (select 1 from kids k where k.id = x and k.parent = auth.uid())) then raise exception 'To nie jest Twoje dziecko.'; end if;
  if coalesce(r, '') <> '' and not (r = any (rooms)) then raise exception 'Nie ma takiej sali.'; end if;
  select ch.code, ch.num into c, n from kid_checkins ch join kids k on k.id = ch.kid where k.parent = auth.uid() and ch.day = kids_today() and ch.out_at is null limit 1;
  if c is null then
    loop
      c := lpad((floor(random() * 10000))::int::text, 4, '0');
      exit when not exists (select 1 from kid_checkins where day = kids_today() and code = c and out_at is null);
    end loop;
  end if;
  if n is null then
    perform pg_advisory_xact_lock(hashtext('kid_num'));
    n := coalesce((select max(num) from kid_checkins where day = kids_today()), 0) + 1;
  end if;
  insert into kid_checkins (kid, day, room, code, num) select x, kids_today(), coalesce(r, ''), c, n from unnest(kid_ids) x
  on conflict (kid, day) do update set room = excluded.room,
    code = case when kid_checkins.out_at is null then kid_checkins.code else excluded.code end,
    num = case when kid_checkins.out_at is null and kid_checkins.num is not null then kid_checkins.num else excluded.num end,
    in_at = now(), out_at = null, out_by = null;
  return c;
end $$;

create or replace function public.kids_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_active() then raise exception 'Meldowanie dzieci jest dla zatwierdzonych członków.'; end if;
  return jsonb_build_object('teacher', kids_teacher(), 'manage', has_flag('manage'), 'rooms', to_jsonb((select rooms from kids_settings where id = 1)),
    'ministries', case when has_flag('manage') then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kids', kids) order by sort, name), '[]'::jsonb) from ministries) end,
    'kids', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'born', k.born, 'allergies', k.allergies, 'notes', k.notes,
        'today', (select jsonb_build_object('room', c.room, 'code', c.code, 'num', c.num, 'in', c.in_at, 'out', c.out_at,
                    'called', exists (select 1 from kid_calls x where x.day = c.day and x.num = c.num::text and x.cleared is null and x.created > now() - interval '20 minutes'))
                  from kid_checkins c where c.kid = k.id and c.day = kids_today())) order by k.created)
      from kids k where k.parent = auth.uid()), '[]'::jsonb));
end $$;

create or replace function public.kids_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not kids_teacher() then raise exception 'Listę sal widzą nauczyciele Kids Club.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kid', k.id, 'name', k.name, 'born', k.born, 'allergies', k.allergies, 'notes', k.notes, 'room', c.room,
      'parent', coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)), 'in', c.in_at, 'out', c.out_at, 'num', c.num,
      'called', exists (select 1 from kid_calls x where x.day = c.day and x.num = c.num::text and x.cleared is null and x.created > now() - interval '20 minutes'),
      'shown', exists (select 1 from kid_calls x where x.day = c.day and x.num = c.num::text and x.cleared is null and x.shown is not null and x.created > now() - interval '20 minutes'))
      order by c.room, c.out_at is not null, k.name)
    from kid_checkins c join kids k on k.id = c.kid join people p on p.id = k.parent where c.day = kids_today()), '[]'::jsonb);
end $$;

-- odbiór po kodzie: jak w dzieci.sql, do tego zdjęcie wezwania z rzutnika
create or replace function public.kid_pickup(c text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare names text; par uuid; nums text[];
begin
  if not kids_teacher() then raise exception 'Dzieci wydają nauczyciele Kids Club.'; end if;
  select string_agg(k.name, ', ' order by k.name), min(k.parent::text)::uuid, array_agg(distinct ch.num::text) into names, par, nums from kid_checkins ch join kids k on k.id = ch.kid
  where ch.day = kids_today() and ch.code = btrim(c) and ch.out_at is null;
  if names is null then raise exception 'Nie ma dziecka z takim kodem (albo już odebrane).'; end if;
  update kid_checkins set out_at = now(), out_by = auth.uid() where day = kids_today() and code = btrim(c) and out_at is null;
  update kid_calls set cleared = now() where day = kids_today() and cleared is null and num = any (nums);
  perform inbox_add(array[par], 'Odebrano: ' || names, 'Dziecko odebrane z Kids Club o ' || to_char(now() at time zone 'Europe/Warsaw', 'HH24:MI') || '.', './dzieci');
  return to_jsonb(names);
end $$;

-- aktywne wezwania (rzutnik i nauczyciele): dzisiejsze, niezdjęte, z ostatnich 20 minut
create or replace function public.kid_calls_list() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_active() then raise exception 'Tylko dla członków.'; end if;
  delete from kid_calls where day < kids_today() - 1;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'num', num, 'room', room, 'created', created, 'shown', shown is not null) order by created)
    from kid_calls where day = kids_today() and cleared is null and created > now() - interval '20 minutes'), '[]'::jsonb);
end $$;

-- nauczyciel: wezwij rodzica numerem (bez powtórzeń; najwyżej 12 naraz); rodzic zameldowanego dziecka — powiadomienie
create or replace function public.kid_call(n text, r text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v text := upper(btrim(coalesce(n, ''))); par uuid; names text; rm text;
begin
  if not kids_teacher() then raise exception 'Rodziców wzywają nauczyciele Kids Club.'; end if;
  if v !~ '^[0-9A-Z]{1,6}$' then raise exception 'Wpisz numer (do 6 znaków).'; end if;
  select min(k.parent::text)::uuid, string_agg(k.name, ', ' order by k.name), max(nullif(ch.room, '')) into par, names, rm from kid_checkins ch join kids k on k.id = ch.kid
  where ch.day = kids_today() and ch.num::text = v and ch.out_at is null;
  if not exists (select 1 from kid_calls where day = kids_today() and num = v and cleared is null and created > now() - interval '20 minutes') then
    if (select count(*) from kid_calls where day = kids_today() and cleared is null and created > now() - interval '20 minutes') >= 12 then
      raise exception 'Jest już 12 wezwań — zdejmij któreś.';
    end if;
    insert into kid_calls (num, room) values (v, left(coalesce(nullif(btrim(r), ''), rm, ''), 40));
    if par is not null then
      perform inbox_add(array[par], 'Prosimy o odbiór dziecka', 'Kids Club prosi o odbiór: ' || names || coalesce(' (' || nullif(rm, '') || ')', '') || '. Twój numer: ' || v || '.', './dzieci');
    end if;
  end if;
  return kid_calls_list();
end $$;

-- nauczyciel: zdejmij jedno wezwanie albo wszystkie (cid = null)
create or replace function public.kid_call_clear(cid bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not kids_teacher() then raise exception 'Wezwania zdejmują nauczyciele Kids Club.'; end if;
  update kid_calls set cleared = now() where day = kids_today() and cleared is null and (cid is null or id = cid);
  return kid_calls_list();
end $$;

-- komputer z rzutnikiem: numer pokazany na ekranie albo zdjęty z ekranu (osoba przy rzutniku)
create or replace function public.kid_call_shown(cid bigint, on_ boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_active() then raise exception 'Tylko dla członków.'; end if;
  update kid_calls set shown = case when on_ then coalesce(shown, now()) end where id = cid and day = kids_today();
end $$;
revoke all on function public.kid_call_shown(bigint, boolean) from public, anon;
grant execute on function public.kid_call_shown(bigint, boolean) to authenticated;

revoke all on function public.kid_checkin(text[], text), public.kids_mine(), public.kids_board(), public.kid_pickup(text),
  public.kid_calls_list(), public.kid_call(text, text), public.kid_call_clear(bigint) from public, anon;
grant execute on function public.kid_checkin(text[], text), public.kids_mine(), public.kids_board(), public.kid_pickup(text),
  public.kid_calls_list(), public.kid_call(text, text), public.kid_call_clear(bigint) to authenticated;
