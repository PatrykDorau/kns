-- Pytania (Q&A) do dowolnego wydarzenia: każdy z linkiem albo kodem QR (/pytania?t=<token>, bez konta) zadaje
-- pytanie, widzi wszystkie pytania i daje „łapkę w górę” innym (jedna od urządzenia). Moderują: twórca wydarzenia,
-- osoby z prawem edycji i moderatorzy wybrani przy włączaniu — ukrywanie, usuwanie, „teraz odpowiadamy”, odpowiedziane,
-- zamknięcie pytań. Tabele tylko przez funkcje (bez polityk RLS).
-- Czas życia: otwarte do 30 dni po wydarzeniu, potem archiwum (tylko do odczytu), po roku w archiwum znikają; członek
-- (bez prawa edycji) może mieć naraz najwyżej 3 aktywne. Czyszczenie przy włączaniu i zadawaniu pytań (bez harmonogramu).

create table if not exists public.qa_boards (
  event_id text primary key references public.events(id) on delete cascade,
  token text not null unique default left(md5(random()::text || clock_timestamp()::text), 16),
  open boolean not null default true,
  moderators uuid[] not null default '{}',
  created_by uuid references public.people(id) on delete set null,
  created timestamptz not null default now()
);
alter table public.qa_boards add column if not exists expires timestamptz;
-- ekran pytań na rzutniku: tło (minimal | jasne | brak) i prośba moderatora o wyświetlenie, którą przyjmuje osoba przy
-- rzutniku (aplikacja na komputer — jak wezwania z Kids Club); screen_ack — rzutnik pokazuje ekran pytań (null — zdjęty)
alter table public.qa_boards add column if not exists screen_bg text not null default 'minimal';
alter table public.qa_boards add column if not exists screen_req timestamptz;
alter table public.qa_boards add column if not exists screen_by text not null default '';
alter table public.qa_boards add column if not exists screen_ack timestamptz;
create table if not exists public.qa_questions (
  id bigserial primary key,
  event_id text not null references public.qa_boards(event_id) on delete cascade,
  body text not null,
  name text not null default '',
  voter text not null,
  status text not null default 'open' check (status in ('open', 'now', 'answered', 'hidden')),
  votes int not null default 0,
  created timestamptz not null default now()
);
create index if not exists qa_questions_event on public.qa_questions (event_id, created);
create table if not exists public.qa_votes (
  question bigint not null references public.qa_questions(id) on delete cascade,
  voter text not null,
  primary key (question, voter)
);
alter table public.qa_boards enable row level security;
alter table public.qa_questions enable row level security;
alter table public.qa_votes enable row level security;
revoke all on public.qa_boards, public.qa_questions, public.qa_votes from anon, authenticated;

-- kto moderuje pytania wydarzenia
create or replace function public.qa_mod_of(eid text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and is_active() and (has_flag('edit')
    or exists (select 1 from events e where e.id = eid and e.created_by = auth.uid())
    or exists (select 1 from qa_boards b where b.event_id = eid and (b.created_by = auth.uid() or auth.uid() = any(b.moderators))))
$$;
-- tożsamość głosującego: zalogowany — konto, gość — losowy identyfikator z urządzenia
create or replace function public.qa_voter(v text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null then return 'u:' || auth.uid(); end if;
  if v is null or length(v) < 12 or length(v) > 64 or v !~ '^[A-Za-z0-9_-]+$' then raise exception 'Odśwież stronę i spróbuj jeszcze raz.'; end if;
  return 'a:' || v;
end $$;
create or replace function public.qa_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from qa_boards where expires < now() - interval '365 days'
$$;
-- 30 dni po wydarzeniu pytania przechodzą do archiwum (tylko do odczytu), po roku w archiwum znikają
create or replace function public.qa_live(b qa_boards) returns boolean
language sql stable as $$ select b.event_id is not null and (b.expires is null or b.expires >= now() - interval '365 days') $$;
create or replace function public.qa_archived(b qa_boards) returns boolean
language sql stable as $$ select b.expires is not null and b.expires < now() $$;

-- w aplikacji: stan pytań wydarzenia (link, moderatorzy, liczby) — dla członków
create or replace function public.qa_info(eid text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b qa_boards;
begin
  if not is_active() then raise exception 'Tylko dla członków.'; end if;
  select * into b from qa_boards where event_id = eid;
  if not qa_live(b) then return null; end if;
  return jsonb_build_object('token', b.token, 'open', b.open and not qa_archived(b), 'manage', qa_mod_of(eid), 'expires', b.expires,
    'archived', qa_archived(b), 'purge', b.expires + interval '365 days',
    'count', (select count(*) from qa_questions where event_id = eid and status <> 'hidden'),
    'answered', (select count(*) from qa_questions where event_id = eid and status = 'answered'),
    'moderators', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))) order by p.name)
                   from people p where p.id = any(b.moderators)), '[]'::jsonb));
end $$;

-- włączenie (albo zmiana moderatorów / otwarcia): twórca wydarzenia, prawo edycji albo moderator
create or replace function public.qa_setup(eid text, on_ boolean default true, mods uuid[] default null) returns text
language plpgsql security definer set search_path = public as $$
declare b qa_boards; d date; staff boolean := has_flag('edit'); exp timestamptz;
begin
  perform qa_cleanup();
  -- wydarzenie kilkudniowe: liczymy od dnia końca (data->>'endDate')
  select greatest(date, case when data ->> 'endDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (data ->> 'endDate')::date end) into d from events where id = eid;
  if not found then raise exception 'Najpierw zapisz wydarzenie.'; end if;
  if not qa_mod_of(eid) then raise exception 'Pytania włącza twórca wydarzenia albo osoba z prawem edycji.'; end if;
  if mods is not null and cardinality(mods) > 20 then raise exception 'Najwyżej 20 moderatorów.'; end if;
  if not staff and not exists (select 1 from qa_boards where event_id = eid)
     and (select count(*) from qa_boards where created_by = auth.uid() and expires >= now()) >= 3 then raise exception 'Masz już 3 aktywne pytania do wydarzeń — poczekaj, aż przejdą do archiwum.'; end if;
  exp := (coalesce(d, current_date) + 30)::timestamptz; -- otwarte do 30 dni po wydarzeniu (dla wszystkich)
  insert into qa_boards (event_id, created_by, moderators, open, expires)
  values (eid, auth.uid(), coalesce(mods, '{}'), on_, exp)
  on conflict (event_id) do update set open = on_ and not qa_archived(qa_boards), moderators = coalesce(mods, qa_boards.moderators),
    expires = greatest(qa_boards.expires, exp) -- zmiana daty wydarzenia na późniejszą przesuwa termin
  returning * into b;
  return b.token;
end $$;

-- wyłączenie: pytania znikają od razu
create or replace function public.qa_remove(eid text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not qa_mod_of(eid) then raise exception 'Pytania usuwa twórca wydarzenia albo osoba z prawem edycji.'; end if;
  delete from qa_boards where event_id = eid;
end $$;

-- ekran pytań na rzutniku: on — rzutnik go pokazuje, wait — prośba czeka na osobę przy rzutniku (30 min), '' — nic
create or replace function public.qa_screen_state(b qa_boards) returns text
language sql stable as $$
  select case when b.screen_ack is not null and b.screen_ack >= coalesce(b.screen_req, '-infinity'::timestamptz) and b.screen_ack > now() - interval '12 hours' then 'on'
              when b.screen_req > now() - interval '30 minutes' then 'wait' else '' end
$$;

-- strona pytań (także bez konta): tytuł, pytania (ukryte tylko dla moderatorów), moje głosy
create or replace function public.qa_public(t text, v text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b qa_boards; e events; me text; m boolean;
begin
  select * into b from qa_boards where token = t;
  if not qa_live(b) then return null; end if;
  select * into e from events where id = b.event_id;
  me := case when auth.uid() is not null then 'u:' || auth.uid() when v ~ '^[A-Za-z0-9_-]{12,64}$' then 'a:' || v else '' end;
  m := qa_mod_of(b.event_id);
  return jsonb_build_object('title', coalesce(nullif(e.data ->> 'title', ''), 'Pytania'), 'date', e.date, 'place', coalesce(e.data ->> 'place', ''),
    'open', b.open and not qa_archived(b), 'archived', qa_archived(b), 'expires', b.expires, 'mod', m, 'signed', auth.uid() is not null,
    'endDate', coalesce(e.data ->> 'endDate', ''), 'bg', b.screen_bg, 'screen', qa_screen_state(b),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'name', q.name, 'status', q.status, 'votes', q.votes,
        'created', q.created, 'mine', q.voter = me, 'voted', exists (select 1 from qa_votes x where x.question = q.id and x.voter = me))
        order by q.created)
      from qa_questions q where q.event_id = b.event_id and (m or q.status <> 'hidden')), '[]'::jsonb));
end $$;

-- nowe pytanie: krótkie, z limitem (5 na 10 minut z jednego urządzenia, 300 na godzinę na wydarzenie)
create or replace function public.qa_ask(t text, v text, body text, name text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare b qa_boards; me text := qa_voter(v); txt text := btrim(regexp_replace(coalesce(body, ''), '\s+', ' ', 'g')); nm text := left(btrim(coalesce(name, '')), 60); id bigint;
begin
  perform qa_cleanup();
  select * into b from qa_boards where token = t;
  if not qa_live(b) then raise exception 'Nie ma takich pytań — zeskanuj kod jeszcze raz.'; end if;
  if not b.open or qa_archived(b) then raise exception 'Zadawanie pytań jest już zamknięte.'; end if;
  if length(txt) < 3 then raise exception 'Wpisz pytanie.'; end if;
  if length(txt) > 500 then raise exception 'Pytanie może mieć najwyżej 500 znaków.'; end if;
  if (select count(*) from qa_questions where voter = me and created > now() - interval '10 minutes') >= 5 then raise exception 'Za dużo pytań naraz — spróbuj za kilka minut.'; end if;
  if (select count(*) from qa_questions where event_id = b.event_id and created > now() - interval '1 hour') >= 300
     or (select count(*) from qa_questions where event_id = b.event_id) >= 2000 then raise exception 'Osiągnięto limit pytań.'; end if;
  if exists (select 1 from qa_questions where event_id = b.event_id and lower(qa_questions.body) = lower(txt)) then raise exception 'Takie pytanie już jest — daj mu łapkę w górę.'; end if;
  insert into qa_questions (event_id, body, name, voter) values (b.event_id, txt, nm, me) returning qa_questions.id into id;
  return id;
end $$;

-- łapka w górę (albo cofnięcie) — jedna od urządzenia lub konta
create or replace function public.qa_vote(t text, v text, qid bigint, up boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare b qa_boards; me text := qa_voter(v); n int;
begin
  select * into b from qa_boards where token = t;
  if not qa_live(b) or not exists (select 1 from qa_questions where id = qid and event_id = b.event_id and status <> 'hidden') then raise exception 'Nie ma takiego pytania.'; end if;
  if qa_archived(b) then raise exception 'Pytania są już w archiwum.'; end if;
  if up then insert into qa_votes (question, voter) values (qid, me) on conflict do nothing;
  else delete from qa_votes where question = qid and voter = me; end if;
  update qa_questions set votes = (select count(*) from qa_votes where question = qid) where id = qid returning votes into n;
  return n;
end $$;

-- moderacja: now (teraz odpowiadamy — tylko jedno), answered, open (przywróć), hidden, delete; autor może usunąć swoje
create or replace function public.qa_mod(t text, qid bigint, act text, v text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b qa_boards; q qa_questions;
begin
  select * into b from qa_boards where token = t;
  select * into q from qa_questions where id = qid and event_id = b.event_id;
  if q.id is null then raise exception 'Nie ma takiego pytania.'; end if;
  if act = 'delete' and not qa_mod_of(b.event_id) and q.voter = qa_voter(v) then delete from qa_questions where id = qid; return; end if;
  if not qa_mod_of(b.event_id) then raise exception 'Pytania moderuje prowadzący.'; end if;
  if qa_archived(b) and act <> 'delete' then raise exception 'Pytania są już w archiwum (tylko do odczytu).'; end if;
  if act = 'delete' then delete from qa_questions where id = qid;
  elsif act in ('now', 'answered', 'open', 'hidden') then
    if act = 'now' then update qa_questions set status = 'open' where event_id = b.event_id and status = 'now'; end if;
    update qa_questions set status = act where id = qid;
  else raise exception 'Nieznane działanie.'; end if;
end $$;

-- otwarcie / zamknięcie zadawania pytań ze strony pytań
create or replace function public.qa_open(t text, on_ boolean) returns void
language plpgsql security definer set search_path = public as $$
declare b qa_boards;
begin
  select * into b from qa_boards where token = t;
  if b.event_id is null or not qa_mod_of(b.event_id) then raise exception 'Pytania moderuje prowadzący.'; end if;
  if qa_archived(b) and on_ then raise exception 'Pytania są już w archiwum.'; end if;
  update qa_boards set open = on_ where event_id = b.event_id;
end $$;

-- moderator: tło ekranu pytań
create or replace function public.qa_screen_bg(t text, bg text) returns void
language plpgsql security definer set search_path = public as $$
declare b qa_boards;
begin
  select * into b from qa_boards where token = t;
  if b.event_id is null or not qa_mod_of(b.event_id) then raise exception 'Pytania moderuje prowadzący.'; end if;
  if bg not in ('minimal', 'jasne', 'brak') then raise exception 'Nieznane tło.'; end if;
  update qa_boards set screen_bg = bg where event_id = b.event_id;
end $$;
-- moderator: prośba do rzutnika o pokazanie ekranu pytań (osoba przy rzutniku przyjmuje albo odkłada)
create or replace function public.qa_screen_request(t text) returns text
language plpgsql security definer set search_path = public as $$
declare b qa_boards;
begin
  select * into b from qa_boards where token = t;
  if b.event_id is null or not qa_mod_of(b.event_id) then raise exception 'Pytania moderuje prowadzący.'; end if;
  if qa_archived(b) then raise exception 'Pytania są już w archiwum.'; end if;
  if qa_screen_state(b) = 'on' then return 'on'; end if;
  update qa_boards set screen_req = now(), screen_by = coalesce((select coalesce(nullif(name, ''), split_part(email, '@', 1)) from people where id = auth.uid()), '')
   where event_id = b.event_id returning * into b;
  return qa_screen_state(b);
end $$;
-- komputer z rzutnikiem: prośby czekające na decyzję (członkowie zalogowani w aplikacji na komputer)
create or replace function public.qa_screen_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_active() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.event_id, 'token', b.token, 'title', coalesce(nullif(e.data ->> 'title', ''), 'Pytania'),
      'by', b.screen_by, 'req', b.screen_req, 'question', (select q.body from qa_questions q where q.event_id = b.event_id and q.status = 'now' limit 1)) order by b.screen_req)
    from qa_boards b join events e on e.id = b.event_id
    where qa_screen_state(b) = 'wait' and not qa_archived(b)), '[]'::jsonb);
end $$;
-- komputer z rzutnikiem: ekran pytań pokazany (on_) albo zdjęty / prośba odłożona
create or replace function public.qa_screen_ack(eid text, on_ boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_active() then raise exception 'Tylko dla członków.'; end if;
  if on_ then update qa_boards set screen_ack = now() where event_id = eid;
  else update qa_boards set screen_ack = null, screen_req = null where event_id = eid; end if;
end $$;

revoke all on function public.qa_mod_of(text), public.qa_voter(text), public.qa_cleanup(), public.qa_live(qa_boards), public.qa_archived(qa_boards), public.qa_screen_state(qa_boards) from public, anon, authenticated;
revoke all on function public.qa_screen_list(), public.qa_screen_ack(text, boolean) from public, anon;
grant execute on function public.qa_screen_list(), public.qa_screen_ack(text, boolean) to authenticated;
revoke all on function public.qa_screen_bg(text, text), public.qa_screen_request(text) from public, anon;
grant execute on function public.qa_screen_bg(text, text), public.qa_screen_request(text) to authenticated;
revoke all on function public.qa_info(text), public.qa_setup(text, boolean, uuid[]), public.qa_remove(text) from public, anon;
grant execute on function public.qa_info(text), public.qa_setup(text, boolean, uuid[]), public.qa_remove(text) to authenticated;
revoke all on function public.qa_public(text, text), public.qa_ask(text, text, text, text), public.qa_vote(text, text, bigint, boolean), public.qa_mod(text, bigint, text, text), public.qa_open(text, boolean) from public;
grant execute on function public.qa_public(text, text), public.qa_ask(text, text, text, text), public.qa_vote(text, text, bigint, boolean), public.qa_mod(text, bigint, text, text), public.qa_open(text, boolean) to anon, authenticated;

-- ekran pytań: co pokazać, gdy żadne pytanie nie jest „na ekranie” (ask — „Masz pytanie?” z kodem QR, empty — nic),
-- i ukrycie całego ekranu pytań (screen_off — rzutnik pokazuje czerń; moderator steruje z telefonu)
alter table public.qa_boards add column if not exists screen_idle text not null default 'ask';
alter table public.qa_boards add column if not exists screen_off boolean not null default false;

create or replace function public.qa_public(t text, v text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b qa_boards; e events; me text; m boolean;
begin
  select * into b from qa_boards where token = t;
  if not qa_live(b) then return null; end if;
  select * into e from events where id = b.event_id;
  me := case when auth.uid() is not null then 'u:' || auth.uid() when v ~ '^[A-Za-z0-9_-]{12,64}$' then 'a:' || v else '' end;
  m := qa_mod_of(b.event_id);
  return jsonb_build_object('title', coalesce(nullif(e.data ->> 'title', ''), 'Pytania'), 'date', e.date, 'place', coalesce(e.data ->> 'place', ''),
    'open', b.open and not qa_archived(b), 'archived', qa_archived(b), 'expires', b.expires, 'mod', m, 'signed', auth.uid() is not null,
    'endDate', coalesce(e.data ->> 'endDate', ''), 'bg', b.screen_bg, 'screen', qa_screen_state(b), 'idle', b.screen_idle, 'off', b.screen_off,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'name', q.name, 'status', q.status, 'votes', q.votes,
        'created', q.created, 'mine', q.voter = me, 'voted', exists (select 1 from qa_votes x where x.question = q.id and x.voter = me))
        order by q.created)
      from qa_questions q where q.event_id = b.event_id and (m or q.status <> 'hidden')), '[]'::jsonb));
end $$;

-- moderator: bez pytania na ekranie — „Masz pytanie?” albo nic; ukrycie / pokazanie całego ekranu pytań
create or replace function public.qa_screen_mode(t text, idle text default null, off_ boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare b qa_boards;
begin
  select * into b from qa_boards where token = t;
  if b.event_id is null or not qa_mod_of(b.event_id) then raise exception 'Pytania moderuje prowadzący.'; end if;
  if idle is not null and idle not in ('ask', 'empty') then raise exception 'Nieznany wybór.'; end if;
  update qa_boards set screen_idle = coalesce(idle, screen_idle), screen_off = coalesce(off_, screen_off) where event_id = b.event_id;
end $$;

-- komputer z rzutnikiem: wydarzenia z włączonymi pytaniami (ręczne pokazanie ekranu pytań), najbliższe dacie dzisiejszej
create or replace function public.qa_screen_boards() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_active() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x.o order by x.d) from (
      select jsonb_build_object('id', b.event_id, 'token', b.token, 'title', coalesce(nullif(e.data ->> 'title', ''), 'Pytania'), 'date', e.date, 'screen', qa_screen_state(b)) o,
             abs(e.date::date - current_date) d
        from qa_boards b join events e on e.id = b.event_id
       where qa_live(b) and not qa_archived(b)
       order by abs(e.date::date - current_date) limit 20) x), '[]'::jsonb);
end $$;

revoke all on function public.qa_screen_mode(text, text, boolean), public.qa_screen_boards() from public, anon;
grant execute on function public.qa_screen_mode(text, text, boolean), public.qa_screen_boards() to authenticated;
revoke all on function public.qa_public(text, text) from public;
grant execute on function public.qa_public(text, text) to anon, authenticated;
