-- Kody QR do linków: krótki adres (…/q/<kod>) z terminem ważności — po terminie strona mówi „kod wygasł”.
-- Tworzy każdy z dostępem do modułu „qr” (Administracja → Moduły); zmienia i usuwa autor albo administrator.
-- Po zeskanowaniu adres sprawdza netlify/functions/q.mjs (qr_open — jedyna funkcja dostępna bez konta).
-- Uruchamiać po sprawozdania-rady.sql (module_ok). Można uruchomić ponownie.

create table if not exists public.qr_links (
  id text primary key,
  name text not null default '',
  url text not null,
  expires timestamptz,               -- null = bez terminu
  opens int not null default 0,
  author uuid references public.people(id) on delete set null,
  created timestamptz not null default now()
);
create index if not exists qr_links_author on public.qr_links (author);
alter table public.qr_links enable row level security;
revoke all on public.qr_links from public, anon, authenticated;

create or replace function public.qr_links_list()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare mgr boolean := has_flag('manage');
begin
  if not is_active() or not module_ok('qr') then raise exception 'Nie masz dostępu do kodów QR.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'url', q.url, 'expires', q.expires, 'opens', q.opens, 'created', q.created,
      'mine', q.author is not distinct from auth.uid(),
      'author', (select coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)) from people p where p.id = q.author)) order by q.created desc)
    from qr_links q where q.author = auth.uid() or mgr), '[]'::jsonb);
end $$;

-- code null — nowy kod; zwraca kod
create or replace function public.qr_link_save(code text, nm text, link text, until timestamptz)
returns text language plpgsql security definer set search_path to 'public' as $$
declare nid text; abc constant text := 'abcdefghjkmnpqrstuvwxyz23456789'; -- bez znaków łatwych do pomylenia
begin
  if not is_active() or not module_ok('qr') then raise exception 'Nie masz dostępu do kodów QR.'; end if;
  link := btrim(coalesce(link, '')); nm := left(btrim(coalesce(nm, '')), 80);
  if link !~* '^https?://[^\s/@]+\.[^\s]+$' or length(link) > 1500 then raise exception 'Link musi zaczynać się od https:// i prowadzić do strony.'; end if;
  if link ~* '^https?://[^/]+/q/[a-z0-9]{6}$' then raise exception 'To już jest krótki link z kodu QR — wpisz adres docelowy.'; end if;
  if code is null then
    if until is not null and until <= now() then raise exception 'Termin ważności musi być w przyszłości.'; end if;
    if (select count(*) from qr_links where author = auth.uid()) >= 200 then raise exception 'Masz już 200 kodów — usuń niepotrzebne.'; end if;
    loop
      select string_agg(substr(abc, 1 + (get_byte(decode(replace(gen_random_uuid()::text, '-', ''), 'hex'), i) % length(abc)), 1), '') into nid from generate_series(0, 5) i;
      insert into qr_links (id, name, url, expires, author) values (nid, nm, link, until, auth.uid()) on conflict do nothing;
      if found then return nid; end if;
    end loop;
  end if;
  update qr_links set name = nm, url = link, expires = until where id = code and (author = auth.uid() or has_flag('manage'));
  if not found then raise exception 'Ten kod może zmienić tylko jego autor albo administrator.'; end if;
  return code;
end $$;

create or replace function public.qr_link_delete(code text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  delete from qr_links where id = code and is_active() and (author = auth.uid() or has_flag('manage'));
  if not found then raise exception 'Ten kod może usunąć tylko jego autor albo administrator.'; end if;
end $$;

-- zeskanowanie (bez konta): adres docelowy tylko dla ważnego kodu
create or replace function public.qr_open(code text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare q qr_links;
begin
  select * into q from qr_links where id = lower(coalesce(code, ''));
  if not found then return jsonb_build_object('state', 'none'); end if;
  if q.expires is not null and q.expires <= now() then return jsonb_build_object('state', 'expired'); end if;
  update qr_links set opens = opens + 1 where id = q.id;
  return jsonb_build_object('state', 'ok', 'url', q.url);
end $$;

revoke all on function public.qr_links_list() from public, anon;
revoke all on function public.qr_link_save(text, text, text, timestamptz) from public, anon;
revoke all on function public.qr_link_delete(text) from public, anon;
revoke all on function public.qr_open(text) from public;
grant execute on function public.qr_links_list(), public.qr_link_save(text, text, text, timestamptz), public.qr_link_delete(text) to authenticated;
grant execute on function public.qr_open(text) to anon, authenticated;
