// Baza danych (Supabase) jako „folder wspólny” aplikacji na komputer: te same funkcje co folder na dysku
// albo Dysk Google (sharedRead, sharedWrite, sharedSongsRead…), więc reszta aplikacji się nie zmienia.
// Logowanie: to samo konto Google co do Dysku (token tożsamości → Supabase). Załączniki zostają na Dysku.
// Dostępu pilnuje baza (reguły RLS według rang) — taka sama jak w aplikacji na telefon.
import { createClient } from '@supabase/supabase-js'

export const BAZA = 'baza'
export const CLOUD = {
  pushUrl: 'https://kns-nabo.netlify.app/api/push',
  url: 'https://igkjlgdpvgdeqfqctnnf.supabase.co',
  key: 'sb_publishable_Ji4v_zRY2OGsMRAWwiis-g_x6WAYCPI', // klucz publiczny — dostępu pilnuje baza
}

const day = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null)
const songKey = s => String(s.title || '') + '|' + (s.number || '')

export function createCloud(api, sb = createClient(CLOUD.url, CLOUD.key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'kns-baza' },
})) {
  let person = null // { email, status, roles } — zalogowana osoba
  let remoteSongs = new Map() // id → wiersz pieśni z ostatniego odczytu (do wysyłania tylko zmian)

  function toError(error) {
    const msg = String(error?.message || error || '')
    if (/Failed to fetch|NetworkError/i.test(msg)) return 'Brak połączenia z bazą — sprawdź internet.'
    if (error?.code === '42501' || /row-level security|permission denied/i.test(msg)) return 'Brak uprawnień do zmian — poproś administratora (telefon → Osoby) o rangę z prawem edycji.'
    return msg || 'Błąd bazy danych.'
  }
  const check = res => { if (res.error) throw Object.assign(new Error(toError(res.error)), { db: true }); return res.data }
  async function all(query) {
    const out = []
    for (let from = 0; ; from += 1000) {
      const rows = check(await query().range(from, from + 999))
      out.push(...rows)
      if (rows.length < 1000) return out
    }
  }
  // Napisy pieśni przez internet: kanał na żywo „napisy-<klucz>” (bez zapisu w bazie, bez logowania). Strona
  // kns-nabo.netlify.app/napisy?k=<klucz> (OBS na komputerze od streamu, w dowolnej sieci) pokazuje to, co tu nadajemy,
  // a po połączeniu prosi („hello”) o bieżącą zwrotkę.
  // Jeden kanał na klucz w tej aplikacji — wspólny dla nadawania (rzutnik) i odbioru (stream). Dwa kanały o tej samej
  // nazwie na jednym połączeniu serwer traktuje jak duplikat i jeden zamyka — stąd wcześniejsze „znikanie” napisów.
  // Rzutnik i stream na tym samym komputerze: zwrotka idzie od razu, bez internetu (serwer i tak nie odsyła własnych
  // wiadomości). Zerwany kanał otwiera się sam (coraz rzadziej: 1, 2, 4… do 30 s), a odbiorca co 20 s prosi o
  // bieżącą zwrotkę (gdyby jakaś wiadomość zginęła).
  const chans = new Map() // klucz → { ch, ok, listeners, retry, timer }
  let lyricsKey = '', lyricsNow = { text: '' }
  const wanted = (key, c) => chans.get(key) === c && (c.listeners.size > 0 || lyricsKey === key)
  function openChan(key, c) {
    const ch = sb.channel('napisy-' + key, { config: { broadcast: { self: false } } })
    c.ch = ch; c.ok = false
    ch.on('broadcast', { event: 'napisy' }, ({ payload }) => { if (lyricsKey !== key) c.listeners.forEach(f => f(String(payload?.text || ''))) })
    ch.on('broadcast', { event: 'hello' }, () => { if (lyricsKey === key) lyricsSend() })
    ch.subscribe(status => {
      if (c.ch !== ch) return // stary kanał (po ponownym otwarciu)
      if (status === 'SUBSCRIBED') {
        c.ok = true; c.retry = 0
        if (lyricsKey === key) lyricsSend()
        else if (c.listeners.size) ch.send({ type: 'broadcast', event: 'hello', payload: {} }).catch(() => {})
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        c.ok = false
        if (!wanted(key, c)) return
        clearTimeout(c.timer)
        c.timer = setTimeout(() => { if (!wanted(key, c)) return; const old = c.ch; openChan(key, c); sb.removeChannel(old).catch(() => {}) }, Math.min(30000, 1000 * 2 ** c.retry++))
      }
    })
  }
  function chanFor(key) {
    let c = chans.get(key)
    if (!c) { c = { ch: null, ok: false, listeners: new Set(), retry: 0, timer: 0 }; chans.set(key, c); openChan(key, c) }
    return c
  }
  function release(key) {
    const c = chans.get(key)
    if (!c || c.listeners.size || lyricsKey === key) return
    clearTimeout(c.timer); chans.delete(key); sb.removeChannel(c.ch).catch(() => {})
  }
  const lyricsSend = () => { const c = chans.get(lyricsKey); if (c?.ok) c.ch.send({ type: 'broadcast', event: 'napisy', payload: lyricsNow }).catch(() => {}) }
  // Nadawanie z rzutnika (klucz '' = wyłączone).
  function lyrics(key, text) {
    if (key !== lyricsKey) { const old = lyricsKey; lyricsKey = key; if (old) release(old); if (key) chanFor(key) }
    lyricsNow = { text: String(text || '') }
    if (!key) return
    lyricsSend()
    chans.get(key)?.listeners.forEach(f => f(lyricsNow.text)) // stream na tym samym komputerze — od razu
  }
  // Odbiór napisów (stream): z innego komputera przez internet albo z rzutnika na tym samym komputerze.
  function listenLyrics(key, onText) {
    const c = chanFor(key)
    c.listeners.add(onText)
    if (lyricsKey === key) onText(lyricsNow.text)
    else if (c.ok) c.ch.send({ type: 'broadcast', event: 'hello', payload: {} }).catch(() => {})
    const ask = setInterval(() => { if (lyricsKey !== key && c.ok) c.ch.send({ type: 'broadcast', event: 'hello', payload: {} }).catch(() => {}) }, 20000)
    return () => { clearInterval(ask); c.listeners.delete(onText); release(key) }
  }
  // Stan kanału (do pulpitu Stream): 'local' — rzutnik na tym komputerze, 'ok', 'connecting'.
  const lyricsLink = key => (lyricsKey === key ? 'local' : chans.get(key)?.ok ? 'ok' : 'connecting')

  // Obraz rzutnika przez sieć: kanał do zestawienia połączenia (oferta, odpowiedź, adresy) — sam obraz idzie
  // bezpośrednio między komputerami. Zerwany kanał otwiera się sam.
  // Każdy kanał ma własne połączenie z serwerem — nadawanie i odbiór w jednej aplikacji (test na jednym komputerze)
  // nie gryzą się (ten sam kanał na jednym połączeniu serwer zamyka, a własnych wiadomości nie odsyła).
  // prefix — rodzaj kanału: „ekran” (obraz rzutnika), „pilot” (pilot kaznodziei), „slajdy” (numer slajdu dla Stream)
  function signal(key, onMsg, prefix = 'ekran') {
    const rt = typeof window === 'undefined' ? sb : createClient(CLOUD.url, CLOUD.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
    let ch = null, ok = false, closed = false, retry = 0, timer: ReturnType<typeof setTimeout> | 0 = 0
    const queue = []
    const open = () => {
      const c = rt.channel(prefix + '-' + key, { config: { broadcast: { self: false } } })
      ch = c; ok = false
      c.on('broadcast', { event: 'm' }, ({ payload }) => { if (!closed && payload) onMsg(payload) })
      c.subscribe(status => {
        if (ch !== c || closed) return
        if (status === 'SUBSCRIBED') { ok = true; retry = 0; while (queue.length) c.send({ type: 'broadcast', event: 'm', payload: queue.shift() }).catch(() => {}) }
        else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          ok = false; clearTimeout(timer)
          timer = setTimeout(() => { if (closed) return; const old = ch; open(); rt.removeChannel(old).catch(() => {}) }, Math.min(30000, 1000 * 2 ** retry++))
        }
      })
    }
    open()
    return {
      send: m => { if (ok) ch.send({ type: 'broadcast', event: 'm', payload: m }).catch(() => {}); else if (queue.length < 50) queue.push(m) },
      close: () => { closed = true; clearTimeout(timer); rt.removeChannel(ch).catch(() => {}); if (rt !== sb) rt.realtime.disconnect() },
    }
  }

  // Wynik w kształcie odpowiedzi folderu wspólnego: błąd zamiast wyjątku.
  const safe = job => job().catch(e => ({ error: e.message, needLogin: !!e.needLogin }))

  // Sesja bazy; gdy jej nie ma — logowanie tokenem tożsamości z logowania Google na tym komputerze.
  async function session() {
    const { data } = await sb.auth.getSession()
    if (data?.session) return data.session
    const t = await api.cloudIdToken()
    if (t.error || !t.idToken) throw Object.assign(new Error(t.error || 'Zaloguj się kontem Google.'), { needLogin: true })
    const res = await sb.auth.signInWithIdToken({ provider: 'google', token: t.idToken })
    if (res.error) throw Object.assign(new Error('Logowanie do bazy nie powiodło się: ' + res.error.message), { needLogin: /token|expired|audience/i.test(res.error.message) })
    return res.data.session
  }
  // Konto musi być zatwierdzone — inaczej baza i tak nic nie pokaże.
  async function active() {
    const s = await session()
    const [p] = check(await sb.from('people').select('email,status,roles').eq('id', s.user.id))
    person = p || null
    if (!p) throw new Error('Konta nie ma jeszcze w bazie — zaloguj się ponownie.')
    if (p.status === 'pending') throw new Error(`Konto ${p.email} czeka na zatwierdzenie przez administratora (telefon → Osoby).`)
    if (p.status !== 'active') throw new Error(`Konto ${p.email} nie ma dostępu do danych kościoła.`)
    return p
  }

  return {
    account: () => (person ? { provider: 'Baza danych', email: person.email } : null),
    person: () => person,
    // Kim jest zalogowany i co mu wolno (rangi z bazy) — do odblokowania służb na komputerze.
    access: () => safe(async () => {
      const s = await session()
      const [[p], ranks] = await Promise.all([
        sb.from('people').select('email,name,status,roles').eq('id', s.user.id).then(check),
        sb.from('ranks').select('*').then(check),
      ])
      if (!p) throw new Error('Konta nie ma jeszcze w bazie — zaloguj się ponownie.')
      person = p
      const flag = f => (p.roles || []).some(r => ranks.some(x => x.id === r && x[f]))
      return { email: p.email, name: p.name || '', status: p.status, roles: p.roles || [], names: (p.roles || []).map(r => ranks.find(x => x.id === r)?.name).filter(Boolean), edit: flag('can_edit'), manage: flag('manage') }
    }),
    // „Materiały” z aplikacji (protokoły, instrukcje, pliki) z plikiem — do Biblioteki Rzutnika i Mediów w Stream.
    // Baza pokazuje tylko to, co ta osoba może zobaczyć (materiały rady — tylko rada).
    materials: async () => {
      await active()
      const rows = await all(() => sb.from('protocols').select('id,data,kind').order('id'))
      return rows.map(r => r.data || {}).filter(d => d.file).map(d => ({ id: d.id, title: d.title || '', type: d.type || (d.kind === 'material' ? 'plik' : 'protokol'), date: d.date || '', file: d.file, fileName: d.fileName || d.file }))
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    },
    materialUrl: async (path: string) => {
      await session()
      const { data, error } = await sb.storage.from('protokoly').createSignedUrl(path, 3600)
      if (error) throw new Error('Nie udało się pobrać pliku: ' + error.message)
      return data.signedUrl
    },
    // Wydarzenia (kalendarz): zapis od razu w bazie; nowsza wersja w bazie wstrzymuje zapis.
    saveEvent: (ev, base = 0) => safe(async () => {
      const p = await active()
      const [row] = check(await sb.from('events').select('updated').eq('id', ev.id))
      if (row && (row.updated || 0) > base) throw new Error('Ktoś inny zmienił to wydarzenie w międzyczasie — kliknij „Synchronizuj” i spróbuj ponownie.')
      check(await sb.from('events').upsert({ id: ev.id, type: ev.type || 'inne', date: day(ev.date), is_public: (ev.ministries || []).length ? false : ev.public ?? null, ministries: ev.ministries || [], data: ev, updated: ev.updated || Date.now(), updated_by: ev.updatedBy || p.email }))
      return { ok: true }
    }),
    removeEvent: id => safe(async () => { await active(); check(await sb.from('events').delete().eq('id', id)); return { ok: true } }),
    // Podgląd dla gości (bez logowania): to, co baza pokazuje publicznie.
    publicPreview: () => safe(async () => check(await sb.rpc('public_preview'))),
    // wezwania z Kids Club do nakładki na rzutniku (moduł Kids Club w telefonie)
    kidCalls: () => safe(async () => { await active(); return { calls: check(await sb.rpc('kid_calls_list')) || [] } }),
    kidCallShown: (id, on) => safe(async () => { await active(); check(await sb.rpc('kid_call_shown', { cid: id, on_: on })); return { ok: true } }),
    qaScreens: () => safe(async () => { await active(); return { list: check(await sb.rpc('qa_screen_list')) || [] } }),
    // ekran pytań na Streamie: pytanie „na ekranie”, tytuł, tło (jak strona ekranu pytań; działa bez logowania)
    qaPublic: (t: string) => safe(async () => check(await sb.rpc('qa_public', { t, v: 'stream' }))),
    // lista ekranów pytań (wydarzenia z włączonymi pytaniami) — ręczne pokazanie na rzutniku
    qaBoards: () => safe(async () => { await active(); return { list: check(await sb.rpc('qa_screen_boards')) || [] } }),
    qaScreenAck: (id, on) => safe(async () => { await active(); check(await sb.rpc('qa_screen_ack', { eid: id, on_: on })); return { ok: true } }),
    // „Posłuchaj”: linki YouTube i Spotify (czyta też gość).
    // Rzutniki dla Streamu: ten komputer ogłasza swój klucz; Stream wybiera z listy (tylko zatwierdzeni członkowie).
    publishProjector: row => safe(async () => { await active(); check(await sb.from('projector_links').upsert({ ...row, updated: new Date().toISOString() })); return { ok: true } }),
    unpublishProjector: id => safe(async () => { await active(); check(await sb.from('projector_links').delete().eq('id', id)); return { ok: true } }),
    projectors: () => safe(async () => { await active(); return check(await sb.from('projector_links').select('id,name,key,screen,updated').order('updated', { ascending: false })) || [] }),
    listen: () => safe(async () => ((check(await sb.from('site_settings').select('value').eq('key', 'posluchaj')) || [])[0]?.value || {})),
    lyrics, listenLyrics, lyricsLink, signal,
    // Skład zespołu: osoby ze służby muzycznej (dla osób z prawem edycji).
    // Przeczytane ogłoszenia (na koncie — te same co na stronie i telefonie).
    seenAnns: () => safe(async () => { await active(); return { ids: (check(await sb.from('seen_announcements').select('ann_id')) || []).map(x => x.ann_id) } }),
    markSeen: ids => safe(async () => { await active(); check(await sb.rpc('mark_seen', { ids })); return { ok: true } }),
    bandPeople: () => safe(async () => { await active(); return { people: check(await sb.rpc('band_people')) || [] } }),
    // Osoby (administrator): lista, zatwierdzanie, rangi.
    people: () => safe(async () => {
      await active()
      const [people, ranks] = await Promise.all([sb.from('people').select('*').order('requested').then(check), sb.from('ranks').select('*').order('sort').then(check)])
      return { people, ranks }
    }),
    setPerson: (email, status, roles) => safe(async () => {
      await active()
      return { person: check(await sb.rpc('set_person', { person_email: email, new_status: status ?? null, new_roles: Array.isArray(roles) ? roles : null })) }
    }),
    // Powiadomienia do wybranych osób: lista odbiorców i wysyłka przez /api/push (z tokenem logowania).
    directory: () => safe(async () => {
      await active()
      const [people, ranks] = await Promise.all([sb.rpc('people_directory').then(check), sb.from('ranks').select('*').order('sort').then(check)])
      return { people, ranks }
    }),
    // Zawsze w aplikacji (baza); dodatkowo na telefony tych, którzy je włączyli.
    notify: (people, msg) => safe(async () => {
      const s = await session()
      const inApp = check(await sb.rpc('inbox_send', { targets: people, title: msg.title || '', body: msg.body || '', url: msg.url || '' }))
      const res = await fetch(CLOUD.pushUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inbox: true, token: s.access_token }) }).catch(() => null)
      const out = (await res?.json().catch(() => ({}))) || {}
      return { ...(res?.ok ? out : { sent: 0 }), inApp }
    }),
    // Sygnał kamery jako powiadomienie na telefony służby technicznej, które go włączyły (kamera-push.sql, /api/push).
    // ntfy idzie niezależnie (proces główny) — to druga, równoległa droga. Zwraca { sent } albo { error }.
    cuePush: (state, quiet = false) => safe(async () => {
      if (quiet) return { sent: 0 }
      const s = await session()
      const res = await fetch(CLOUD.pushUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cue: true, token: s.access_token, state }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(out.error || 'Powiadomienie nie poszło (' + res.status + ').')
      return out
    }),
    // Powiadomienia w aplikacji (dzwonek).
    inbox: () => safe(async () => ({ list: check(await sb.from('inbox').select('id,title,body,url,created,read').order('created', { ascending: false }).range(0, 49)) || [] })),
    inboxRead: ids => safe(async () => { if (ids.length) check(await sb.from('inbox').update({ read: true }).in('id', ids)); return { ok: true } }),
    // Pierwsze połączenie (po zalogowaniu Google): od razu sprawdza konto.
    connect: () => safe(async () => { await active(); return { ok: true, email: person.email } }),
    signOut: () => sb.auth.signOut({ scope: 'local' }).catch(() => {}),

    sharedRead: () => safe(async () => {
      await active()
      const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10)
      const [rows, events, tpl, news] = await Promise.all([
        all(() => sb.from('services').select('data').order('id')),
        all(() => sb.from('events').select('data,updated,status').or(`date.gte.${since},date.is.null`).order('id')),
        sb.from('templates').select('types').eq('id', 'main').then(check),
        all(() => sb.from('announcements').select('data,audience,updated,status').order('id')),
      ])
      // Teksty pieśni z nabożeństwa (komputer dopasowuje pieśni po tytule i numerze).
      if (!remoteSongs.size) for (const s of await all(() => sb.from('songs').select('*').order('id'))) remoteSongs.set(s.id, s)
      const byKey = new Map([...remoteSongs.values()].filter(s => !s.deleted).map(s => [songKey(s), s]))
      const services = rows.map(r => r.data)
      // Załączniki: ścieżki „pliki/…” → lokalne kopie z Dysku (pobierane dopiero przy wczytaniu w rzutniku).
      const withFiles = services.filter(s => s.files?.length)
      if (withFiles.length) {
        const mapped = await api.cloudMapFiles(withFiles.map(s => ({ id: s.id, files: s.files })))
        if (!mapped.error) for (const m of mapped.services) services.find(s => s.id === m.id).files = m.files
      }
      return {
        list: services.map(s => ({ service: s, songs: (s.songs || []).map(e => byKey.get(songKey(e))).filter(Boolean).map(({ number, title, text }) => ({ number, title, text })) })),
        templates: tpl[0]?.types || null,
        // zgłoszenia czekające na zatwierdzenie — tylko w aplikacji na telefon/w przeglądarce
        events: events.filter(r => (r.status || 'published') === 'published').map(r => ({ ...r.data, updated: Math.max(r.data?.updated || 0, r.updated || 0) })),
        announcements: news.filter(r => (r.status || 'published') === 'published').map(r => ({ ...r.data, updated: Math.max(r.data?.updated || 0, r.updated || 0), audience: r.audience })),
      }
    }),
    sharedWrite: (dir, payload) => safe(async () => {
      const p = await active()
      const svc = payload.service
      let files = [], kept = [], warning = ''
      if (svc.files?.length) {
        const res = await api.cloudStoreFiles(svc)
        if (!res.error) { files = res.files; kept = res.kept } else {
          // Bez dostępu do folderu na Dysku nabożeństwo i tak się zapisuje: pliki, które już są na Dysku (kopie
          // z „dysk-google”), zostają; nowe zostają tylko na tym komputerze.
          const onDrive = f => /[\\/]dysk-google[\\/]/.test(f.path || '') || String(f.path || '').startsWith('pliki/')
          const name = f => String(f.path).split(/[\\/]/).pop()
          kept = svc.files.filter(onDrive).map(f => ({ ...f, path: 'pliki/' + name(f) }))
          const left = svc.files.length - kept.length
          warning = left ? `Zapisano, ale nowe załączniki (${left}) zostały tylko na tym komputerze — ${res.needLogin ? 'zaloguj się ponownie kontem Google' : 'to konto nie ma dostępu do folderu „Aplikacja KNS Nabo” na Dysku'}.` : ''
        }
      }
      const data = { ...svc, files: kept }
      check(await sb.from('services').upsert({ id: svc.id, date: day(svc.date), data, updated: svc.updated || Date.now(), updated_by: svc.updatedBy || p.email }))
      return { files, warning }
    }),
    sharedRemove: (dir, id) => safe(async () => { await active(); check(await sb.from('services').delete().eq('id', id)); return {} }),

    // Pieśni: „mtime” = najnowsza zmiana w bazie; gdy taka sama jak ostatnio — nic nie pobieramy.
    sharedSongsRead: (dir, known) => safe(async () => {
      await active()
      const [last] = check(await sb.from('songs').select('updated').order('updated', { ascending: false }).range(0, 0))
      const mtime = last?.updated || 0
      if (known && mtime === known && remoteSongs.size) return { unchanged: true, mtime }
      const rows = await all(() => sb.from('songs').select('*').order('id'))
      remoteSongs = new Map(rows.map(s => [s.id, s]))
      const deleted = {}
      for (const s of rows) if (s.deleted) deleted[s.id] = s.updated || 0
      return { songs: rows.filter(s => !s.deleted).map(({ id, number, title, text, updated }) => ({ id, number, title, text, updated })), deleted, mtime }
    }),
    // Wysyłane są tylko pieśni nowsze niż w bazie i nowe usunięcia (cała baza mogłaby mieć tysiące pieśni).
    sharedSongsWrite: (dir, { songs, deleted }) => safe(async () => {
      await active()
      const rows = []
      for (const s of songs) {
        const r = remoteSongs.get(s.id)
        if (!r || (!r.deleted && (s.updated || 0) > (r.updated || 0))) rows.push({ id: s.id, number: s.number || '', title: s.title, text: s.text || '', updated: s.updated || Date.now(), deleted: false })
      }
      for (const [id, at] of Object.entries(deleted || {})) {
        const r = remoteSongs.get(id)
        if (r && !r.deleted && at >= (r.updated || 0)) rows.push({ id, number: r.number, title: r.title, text: r.text, updated: at, deleted: true })
      }
      for (let i = 0; i < rows.length; i += 500) check(await sb.from('songs').upsert(rows.slice(i, i + 500)))
      for (const r of rows) remoteSongs.set(r.id, r)
      return { mtime: Math.max(0, ...[...remoteSongs.values()].map(s => s.updated || 0)) }
    }),
  }
}
