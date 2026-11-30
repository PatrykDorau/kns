-- Ankiety przypięte do wydarzenia (sekcja „Dodatki” w formularzu wydarzenia, jak pytania Q&A): tworzy twórca wydarzenia
-- albo osoba z prawem edycji (pastor, rada i administrator — jak dotąd, także bez wydarzenia). Ankieta do wydarzenia
-- jest otwarta do 30 dni po wydarzeniu, potem trafia do archiwum (zamknięta, wyniki dalej widać), a po roku w archiwum
-- znika razem z odpowiedziami. Członek (bez prawa edycji) — najwyżej 3 aktywne naraz i bez rozsyłania powiadomień
-- (widać ją w wydarzeniu i w zakładce „Ankiety”). Usunięcie wydarzenia usuwa jego ankiety. Uruchamiać po ankiety.sql (można ponownie).
alter table public.surveys add column if not exists event_id text references public.events (id) on delete cascade;
alter table public.surveys add column if not exists expires timestamptz;
create index if not exists surveys_event_idx on public.surveys (event_id) where event_id is not null;

-- przy okazji (bez harmonogramu): po terminie — do archiwum (zamknięta), po roku w archiwum — usunięta z odpowiedziami
create or replace function public.survey_cleanup() returns void
language sql security definer set search_path = public as $$
  update surveys set status = 'closed' where status = 'open' and expires is not null and expires < now();
  delete from surveys where expires is not null and expires < now() - interval '365 days';
$$;
-- może dodać ankietę do wydarzenia: twórca wydarzenia albo osoba z prawem edycji
create or replace function public.survey_ev_owner(eid text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and is_active() and (has_flag('edit') or exists (select 1 from events e where e.id = eid and e.created_by = auth.uid()))
$$;
create or replace function public.survey_can_manage(sid text) returns boolean
language sql stable security definer set search_path = public as $$
  select can_broadcast_all() or exists (select 1 from surveys s where s.id = sid and (s.created_by = auth.uid() or (s.event_id is not null and survey_ev_owner(s.event_id))))
$$;
revoke all on function public.survey_cleanup(), public.survey_ev_owner(text), public.survey_can_manage(text) from public, anon, authenticated;

create or replace function public.survey_board() returns jsonb
language plpgsql security definer set search_path = public as $$
declare boss boolean := can_broadcast_all();
begin
  if not is_active() then raise exception 'Ankiety są dla zatwierdzonych członków.'; end if;
  perform survey_cleanup();
  update surveys set status = 'closed' where status = 'open' and closes is not null and closes < current_date;
  return jsonb_build_object('canCreate', boss, 'list', coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'title', s.title, 'description', s.description, 'questions', s.questions, 'anonymous', s.anonymous,
      'status', s.status, 'closes', s.closes, 'created', s.created, 'everyone', s.everyone, 'ranks', s.ranks, 'ministries', s.ministries,
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', coalesce(nullif(x.name, ''), split_part(x.email, '@', 1))) order by x.name)
                          from people x where x.id = any (s.people)), '[]'::jsonb),
      'author', coalesce(nullif(a.name, ''), split_part(a.email, '@', 1)),
      'forMe', auth.uid() = any (survey_targets(s.id)), 'canManage', survey_can_manage(s.id),
      'answered', r.person is not null, 'myAnswers', r.answers,
      'count', (select count(*) from survey_responses x where x.survey_id = s.id),
      'targets', cardinality(survey_targets(s.id)),
      'eventId', s.event_id, 'eventTitle', ev.data ->> 'title', 'eventDate', ev.date, 'expires', s.expires,
      'archived', s.expires is not null and s.expires < now(), 'purge', s.expires + interval '365 days'
    ) order by s.status, s.created desc)
    from surveys s left join people a on a.id = s.created_by
      left join events ev on ev.id = s.event_id
      left join survey_responses r on r.survey_id = s.id and r.person = auth.uid()
    where (auth.uid() = any (survey_targets(s.id)) and (s.status = 'open' or s.created > now() - interval '60 days'))
       or (survey_can_manage(s.id) and (s.created > now() - interval '180 days' or s.expires is not null))), '[]'::jsonb));
end $$;

-- nowa albo zmieniona ankieta; event_id — ankieta do wydarzenia (ustalane tylko przy tworzeniu)
create or replace function public.survey_save(s jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare sid text := s ->> 'id'; old surveys; q jsonb := coalesce(s -> 'questions', '[]'::jsonb); fresh boolean;
  eid text := nullif(s ->> 'event_id', ''); staff boolean := can_broadcast_all() or has_flag('edit'); d date; exp timestamptz;
begin
  if not is_active() then raise exception 'Brak dostępu.'; end if;
  perform survey_cleanup();
  select * into old from surveys where id = sid;
  fresh := old.id is null;
  if not fresh then eid := old.event_id; end if;
  if fresh then
    if eid is not null then
      select greatest(date, case when data ->> 'endDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (data ->> 'endDate')::date end) into d from events where id = eid; -- kilkudniowe: od dnia końca
      if not found then raise exception 'Najpierw zapisz wydarzenie.'; end if;
      if not survey_ev_owner(eid) then raise exception 'Ankietę do wydarzenia dodaje jego twórca albo osoba z prawem edycji.'; end if;
      if not staff and (select count(*) from surveys where created_by = auth.uid() and expires >= now()) >= 3 then
        raise exception 'Masz już 3 aktywne ankiety do wydarzeń — poczekaj, aż przejdą do archiwum.';
      end if;
      exp := (coalesce(d, current_date) + 30)::timestamptz;
    elsif not can_broadcast_all() then raise exception 'Ankietę może utworzyć pastor, rada zboru albo administrator.';
    end if;
  elsif not survey_can_manage(sid) then raise exception 'Tę ankietę zmienia osoba, która ją utworzyła, albo rada zboru.';
  end if;
  if trim(coalesce(s ->> 'title', '')) = '' then raise exception 'Wpisz tytuł ankiety.'; end if;
  if jsonb_typeof(q) <> 'array' or jsonb_array_length(q) = 0 then raise exception 'Dodaj co najmniej jedno pytanie.'; end if;
  if jsonb_array_length(q) > 40 then raise exception 'Najwyżej 40 pytań.'; end if;
  if not coalesce((s ->> 'everyone')::boolean, false) and coalesce(jsonb_array_length(s -> 'ranks'), 0) + coalesce(jsonb_array_length(s -> 'ministries'), 0) + coalesce(jsonb_array_length(s -> 'people'), 0) = 0 then
    raise exception 'Wybierz, kto ma wypełnić ankietę.';
  end if;
  if not fresh and old.questions is distinct from q and exists (select 1 from survey_responses where survey_id = sid) then
    raise exception 'Ktoś już odpowiedział — pytań nie można już zmienić (tytuł, opis i termin — tak).';
  end if;
  insert into surveys (id, title, description, questions, everyone, ranks, ministries, people, anonymous, closes, event_id, expires)
  values (sid, trim(s ->> 'title'), coalesce(s ->> 'description', ''), q, coalesce((s ->> 'everyone')::boolean, false),
    array(select jsonb_array_elements_text(coalesce(s -> 'ranks', '[]'::jsonb))), array(select jsonb_array_elements_text(coalesce(s -> 'ministries', '[]'::jsonb))),
    array(select x::uuid from jsonb_array_elements_text(coalesce(s -> 'people', '[]'::jsonb)) x),
    coalesce((s ->> 'anonymous')::boolean, false), nullif(s ->> 'closes', '')::date, eid, exp)
  on conflict (id) do update set title = excluded.title, description = excluded.description, questions = excluded.questions,
    everyone = excluded.everyone, ranks = excluded.ranks, ministries = excluded.ministries, people = excluded.people, closes = excluded.closes,
    anonymous = case when exists (select 1 from survey_responses where survey_id = sid) then surveys.anonymous else excluded.anonymous end;
  -- powiadomienie adresatów: ankiety pastora, rady, administratora i osób z prawem edycji (członek — bez rozsyłania)
  if fresh and staff then
    perform inbox_add(array(select x from unnest(survey_targets(sid)) x where x <> auth.uid()), 'Ankieta: ' || trim(s ->> 'title'),
      'Prosimy o wypełnienie' || coalesce(' do ' || to_char(nullif(s ->> 'closes', '')::date, 'DD.MM'), '') || '.', './ankiety/' || sid);
  end if;
  return sid;
end $$;
-- ankiety z archiwum nie da się otworzyć ponownie
create or replace function public.survey_status(sid text, st text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not survey_can_manage(sid) then raise exception 'Brak uprawnień.'; end if;
  if st not in ('open', 'closed') then raise exception 'Nieprawidłowy stan.'; end if;
  if st = 'open' and exists (select 1 from surveys where id = sid and expires < now()) then raise exception 'Ankieta jest już w archiwum — utwórz nową.'; end if;
  update surveys set status = st, closes = case when st = 'open' and closes < current_date then null else closes end where id = sid;
end $$;
revoke all on function public.survey_status(text, text) from public, anon;
grant execute on function public.survey_status(text, text) to authenticated;
revoke all on function public.survey_board(), public.survey_save(jsonb) from public, anon;
grant execute on function public.survey_board(), public.survey_save(jsonb) to authenticated;
