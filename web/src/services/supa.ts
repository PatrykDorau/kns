// Dane w bazie Supabase zamiast plików JSON na Dysku Google — ten sam zestaw funkcji co drive.js,
// więc ekrany aplikacji się nie zmieniają. Dostępu pilnuje baza (reguły RLS według rang, supabase/schema.sql).
// Pliki (zdjęcia, filmy, prezentacje) zostają na Dysku Google: do nich potrzebne jest osobne pozwolenie
// Google, o które aplikacja pyta dopiero przy dodawaniu załącznika.
import { createClient } from '@supabase/supabase-js'
import { createDrive } from './drive.ts'

// Rangi z bazy → kształt używany w aplikacji (jak w serwer.gs).
const rank = r => ({ id: r.id, name: r.name, edit: r.can_edit, council: r.council, protocols: r.protocols, manage: r.manage, approve: !!r.approve, builtin: !!r.builtin })
const view = p => ({ email: p.email, name: p.name || '', grupa: p.grupa || '', status: p.status, roles: p.roles || [], requested: p.requested ? new Date(p.requested).getTime() : 0, newsletter: !!p.newsletter, mailPrefs: p.mail_prefs || {} })
const day = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null)

// Klient bazy z npm; w teście z udawaną bazą (vite --mode baza) skrypt udawana-baza.js podstawia window.supabase.
const makeClient = (...a) => ((typeof window !== 'undefined' && window.supabase?.createClient) || createClient)(...a)
export function createSupa(config, client = makeClient(config.supabaseUrl, config.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
})) {
  const sb = client
  let session = null
  // Aplikacja na komputer (strona wbudowana): logowanie tym samym kontem Google co aplikacja — bez drugiego logowania.
  const desk = typeof window !== 'undefined' ? window.knsDesktop : null
  // Link z maila (potwierdzenie konta, nowe hasło, zmiana adresu): ?token_hash=…&type=… — logowanie od razu, w dowolnej
  // przeglądarce (np. w aplikacji Gmail), bez kodu zapisanego tam, gdzie zakładano konto. Szablony maili w Supabase
  // kierują na {{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=email | recovery | email_change.
  let link = null
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
  const th = params?.get('token_hash'), ty = params?.get('type')
  const fromLink = th && ty ? Promise.resolve().then(() => sb.auth.verifyOtp({ token_hash: th, type: ty })).then(r => {
    link = { type: ty, error: r.error ? (/expired|invalid|not found/i.test(r.error.message || '') ? 'Ten link wygasł albo był już użyty — zaloguj się e-mailem i hasłem.' : passError(r.error).message) : '' }
  }, e => { link = { type: ty, error: String(e?.message || e) } }).finally(() => {
    params.delete('token_hash'); params.delete('type')
    history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash)
  }) : Promise.resolve()
  const ready = fromLink.then(() => sb.auth.getSession()).then(async ({ data }) => {
    session = data?.session || null
    if (session || !desk) return
    const token = await desk.idToken().catch(() => null)
    if (!token) return
    const res = await sb.auth.signInWithIdToken({ provider: 'google', token })
    session = res.data?.session || null
  }).catch(() => {})
  sb.auth.onAuthStateChange((_event, s) => { session = s })
  // Świeże powiadomienia w aplikacji, które ta osoba właśnie wywołała — serwer rozsyła je też na telefony.
  const pushInbox = async () => {
    try {
      const res = await fetch((location.protocol.startsWith('http') ? '' : 'https://kns-nabo.netlify.app') + '/api/push', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inbox: true, token: session?.access_token || '' }),
      })
      return await res.json()
    } catch { return {} }
  }
  const files = config.noFiles ? null : createDrive({ ...config, apiUrl: '' }) // tylko załączniki
  const who = () => session?.user?.email || ''

  function toError(error) {
    const msg = String(error?.message || error || '')
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return new Error('Brak połączenia z bazą — sprawdź internet.')
    if (error?.status === 401 || /JWT|not authenticated/i.test(msg)) return Object.assign(new Error('Sesja wygasła — zaloguj się ponownie.'), { auth: true })
    if (error?.code === '42501' || /row-level security|permission denied/i.test(msg)) return new Error('Nie masz uprawnień do tej zmiany — poproś administratora o odpowiednią rangę.')
    return new Error(msg || 'Błąd bazy danych.')
  }
  // błędy logowania hasłem po polsku
  function passError(error) {
    const msg = String(error?.message || error || '')
    if (/Invalid login credentials/i.test(msg)) return new Error('Zły e-mail albo hasło. Konto zakładane przez Google nie ma hasła — ustaw je przez „Nie pamiętam hasła”.')
    if (/Email not confirmed/i.test(msg)) return new Error('Najpierw potwierdź adres — kliknij link w mailu od nas (sprawdź też Spam).')
    if (/Password should be|weak.?password/i.test(msg)) return new Error('Hasło jest za słabe — co najmniej 8 znaków, najlepiej litery i cyfry.')
    if (error?.code === 'over_email_send_rate_limit' || /email rate limit/i.test(msg)) return new Error('Wysłaliśmy już za dużo maili w tej godzinie — spróbuj za godzinę albo zaloguj się przez Google.')
    if (error?.code === 'email_address_not_authorized' || /not authorized/i.test(msg)) return new Error('Na ten adres nie możemy jeszcze wysłać maila (poczta aplikacji nie jest skonfigurowana) — zaloguj się przez Google.')
    if (/rate limit|too many|security purposes/i.test(msg)) return new Error('Za dużo prób naraz — spróbuj za kilka minut.')
    if (/invalid.*email|Unable to validate email/i.test(msg)) return new Error('To nie wygląda na poprawny adres e-mail.')
    if (/Signups not allowed|Email signups are disabled|provider is not enabled/i.test(msg)) return new Error('Logowanie hasłem nie jest jeszcze włączone — użyj Google.')
    if (/same.*password|different from the old/i.test(msg)) return new Error('Nowe hasło musi być inne niż poprzednie.')
    return toError(error)
  }
  const check = res => { if (res.error) throw toError(res.error); return res.data }
  // Wszystkie wiersze (baza oddaje najwyżej 1000 naraz).
  async function all(query) {
    const out = []
    for (let from = 0; ; from += 1000) {
      const rows = check(await query().range(from, from + 999))
      out.push(...rows)
      if (rows.length < 1000) return out
    }
  }
  // Równoczesna edycja: nowsza wersja w bazie wstrzymuje zapis (chyba że force) — tak jak przy plikach na Dysku.
  async function guardNewer(table, id, base, force, what) {
    if (force) return null
    const [row] = check(await sb.from(table).select('*').eq('id', id))
    if (row && !row.deleted && (row.updated || 0) > base) throw Object.assign(new Error(`Ktoś inny zmienił ${what} w międzyczasie.`), { conflict: true, row })
    return row || null
  }
  const withUpdated = r => ({ ...r.data, updated: Math.max(r.data?.updated || 0, r.updated || 0) })
  // Zgłoszenia od członków: status (opublikowane / czeka na zatwierdzenie) i czy to moje.
  const withMeta = r => ({ ...withUpdated(r), status: r.status || 'published', mine: !!session && r.created_by === session.user.id })
  const songsList = async () => (await all(() => sb.from('songs').select('id,number,title,text,chords,meta,updated').eq('deleted', false).order('id')))
  // Załączniki: logowanie Google z dostępem do Dysku dopiero przy pierwszym pliku.
  async function withFiles(job) {
    if (!files) throw new Error('Załączniki nie są dostępne.')
    if (!files.hasDrive()) await files.signIn(false, 'drive')
    await files.prepareFiles()
    try { return await job() } catch (e) {
      if (!e.auth) throw e
      await files.signIn(false, 'drive'); await files.prepareFiles()
      return job()
    }
  }

  const api = {
    enabled: true,
    client: sb, // kanały Realtime (tłumaczenie na żywo)
    async call(action, data: any = {}) {
      if (action === 'public') return check(await sb.rpc('public_preview'))
      // „Posłuchaj”: linki YouTube i Spotify (czyta każdy, także gość; zmienia administrator).
      if (action === 'listen') return (check(await sb.from('site_settings').select('value').eq('key', 'posluchaj')) || [])[0]?.value || {}
      // moduły włączone przez administratora (czyta każdy, także gość)
      if (action === 'moduly') return (check(await sb.from('site_settings').select('value').eq('key', 'moduly')) || [])[0]?.value || {}
      if (action === 'setModules') return check(await sb.rpc('set_site_setting', { k: 'moduly', v: { off: data.off || [], only: data.only || {}, ranks: data.ranks || {}, people: data.people || {}, mute: data.mute || [], navOff: data.navOff || [] } }))
      if (action === 'setListen') return check(await sb.rpc('set_site_setting', { k: 'posluchaj', v: { youtube: data.youtube || '', youtubeMore: data.youtubeMore || '', spotify: data.spotify || '' } }))
      // Terminarz ASB — także dla gości (bez prowadzących i notatek).
      if (action === 'asbPublic') return check(await sb.rpc('asb_public'))
      if (!session) throw Object.assign(new Error('Brak logowania.'), { auth: true })
      if (action === 'me') {
        const [rows, ranks] = await Promise.all([sb.from('people').select('*').eq('id', session.user.id), sb.from('ranks').select('*').order('sort')].map(q => q.then(check)))
        if (!rows.length) throw new Error('Nie znaleziono konta w bazie — wyloguj się i zaloguj ponownie.')
        return { person: view(rows[0]), ranks: ranks.map(rank) }
      }
      if (action === 'people') {
        const [rows, ranks] = await Promise.all([sb.from('people').select('*').order('requested'), sb.from('ranks').select('*').order('sort')].map(q => q.then(check)))
        return { people: rows.map(view), ranks: ranks.map(rank) }
      }
      if (action === 'askAgain') return check(await sb.rpc('person_ask_again'))
      if (action === 'setPerson') {
        const p = check(await sb.rpc('set_person', { person_email: data.email, new_status: data.status ?? null, new_roles: Array.isArray(data.roles) ? data.roles : null }))
        return { person: view(p) }
      }
      // Powiadomienia do wybranych osób: lista osób i wysyłka przez /api/push (z tokenem logowania).
      if (action === 'directory') return { people: check(await sb.rpc('people_directory')) }
      // Powiadomienie do wybranych: zawsze w aplikacji (baza), dodatkowo na telefony (jeśli ktoś włączył).
      if (action === 'notify') {
        const inApp = check(await sb.rpc('inbox_send', { targets: data.people, title: data.title || '', body: data.body || '', url: data.url || '' }))
        const out = await pushInbox()
        return { sent: out.sent || 0, inApp }
      }
      // Świeże powiadomienia w aplikacji, które właśnie wywołałem — także na telefony odbiorców (jeśli włączyli).
      if (action === 'pushInbox') return pushInbox()
      // Próbny newsletter e-mail (wysyła skrypt Google w ciągu 5 minut) i jego stan.
      if (action === 'testNewsletter') return { id: check(await sb.rpc('request_test_newsletter')) }
      if (action === 'mailStatus') return (check(await sb.from('mail_requests').select('id,sent').eq('id', data.id)) || [])[0] || null
      // Powiadomienia w aplikacji (dzwonek): moje wpisy, oznaczanie jako przeczytane.
      if (action === 'inbox') return check(await sb.from('inbox').select('id,title,body,url,created,read').order('created', { ascending: false }).range(0, 49)) || []
      if (action === 'inboxRead') {
        for (const id of data.ids || []) check(await sb.from('inbox').update({ read: true }).eq('id', id))
        return { ok: true }
      }
      // Zgłoszenie do służby: telefony liderów (wpis w aplikacji robi baza).
      if (action === 'ministryPush') {
        const res = await fetch((location.protocol.startsWith('http') ? '' : 'https://kns-nabo.netlify.app') + '/api/push', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ministry: true, token: session.access_token, id: data.id }),
        })
        return res.json().catch(() => ({}))
      }
      // (starsze) Nowe zgłoszenie: powiadomienie dla zatwierdzających — teraz przez pushInbox.
      if (action === 'review') {
        const res = await fetch((location.protocol.startsWith('http') ? '' : 'https://kns-nabo.netlify.app') + '/api/push', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ review: true, token: session.access_token, title: data.title }),
        })
        return res.json().catch(() => ({}))
      }
      // Profil: imię i nazwisko, grupka; podpowiedzi grupek.
      if (action === 'setProfile') return { person: view(check(await sb.rpc('set_my_profile', { new_name: data.name, new_group: data.grupa || '' }))) }
      if (action === 'groups') return { groups: check(await sb.rpc('group_names')) || [] }
      // Służby: tablica, zgłoszenia, akceptacja (lider/administrator), edycja.
      if (action === 'ministries') return check(await sb.rpc('ministry_board')) || []
      if (action === 'ministryInternal') return check(await sb.rpc('ministry_set_internal', { mid: data.id, txt: data.text || '' }))
      // Dyspozycyjność w służbach (niedziele): moje odpowiedzi, tabela dla lidera, przypomnienie.
      if (action === 'availability') return check(await sb.rpc('availability_board')) || []
      if (action === 'availabilitySet') return check(await sb.rpc('availability_set', { mid: data.id, d: data.day, st: data.state || null }))
      if (action === 'availabilityRemind') return check(await sb.rpc('availability_remind', { mid: data.id }))
      // grafik służby (lider): osoba na niedzielę — tak/nie; wysłanie grafiku (powiadomienia)
      if (action === 'scheduleToggle') return check(await sb.rpc('schedule_toggle', { mid: data.id, d: data.day, who: data.person }))
      if (action === 'schedulePublish') { const n = check(await sb.rpc('schedule_publish', { mid: data.id })); if (n) await pushInbox().catch(() => null); return n }
      // grafik, część 2: role, odpowiedzi na zaproszenia, moje służby, skład na niedzielę
      if (action === 'scheduleRole') return check(await sb.rpc('schedule_role', { mid: data.id, d: data.day, who: data.person, r: data.role || '' }))
      if (action === 'scheduleSelf') { const r = check(await sb.rpc('schedule_self', { mid: data.id, d: data.day, joining: !!data.join, r: data.role || '' })); await pushInbox().catch(() => null); return r }
      if (action === 'ministrySelf') return check(await sb.rpc('ministry_set_self', { mid: data.id, on_: !!data.on }))
      if (action === 'ministryRoles') return check(await sb.rpc('ministry_set_roles', { mid: data.id, r: data.roles || [] }))
      if (action === 'scheduleAnswer') { const r = check(await sb.rpc('schedule_answer', { mid: data.id, d: data.day, ok: !!data.ok })); if (!data.ok) await pushInbox().catch(() => null); return r }
      if (action === 'myDuties') return check(await sb.rpc('my_duties')) || []
      if (action === 'sundayLineup') return check(await sb.rpc('sunday_lineup'))
      // projekty i zadania
      if (action === 'tasks') return check(await sb.rpc('tasks_board')) || []
      if (action === 'myTasks') return check(await sb.rpc('my_tasks')) || []
      if (action === 'taskSave') { const id = check(await sb.rpc('task_save', { t: { id: data.id || '', board: data.board || '', title: data.title, notes: data.notes || '', status: data.status, priority: data.priority, assignee: data.assignee || '', due: data.due || '' } })); await pushInbox().catch(() => null); return id }
      if (action === 'taskStatus') return check(await sb.rpc('task_status', { tid: data.id, st: data.status }))
      if (action === 'taskDelete') return check(await sb.rpc('task_delete', { tid: data.id }))
      // finanse służb
      if (action === 'finance') return check(await sb.rpc('finance_board', { y: data.year }))
      if (action === 'financePlan') return check(await sb.rpc('finance_plan', { mid: data.id, y: data.year, amount: data.amount, n: data.note || '' }))
      if (action === 'financeExpense') return check(await sb.rpc('finance_expense_add', { mid: data.id, d: data.day || null, amount: data.amount, t: data.title }))
      if (action === 'financeExpenseDelete') return check(await sb.rpc('finance_expense_delete', { eid: data.id }))
      // meldowanie dzieci
      if (action === 'kids') return check(await sb.rpc('kids_mine'))
      if (action === 'kidsBoard') return check(await sb.rpc('kids_board')) || []
      if (action === 'kidSave') return check(await sb.rpc('kid_save', { k: { id: data.id || '', name: data.name, born: String(data.born || ''), allergies: data.allergies || '', notes: data.notes || '' } }))
      if (action === 'kidDelete') return check(await sb.rpc('kid_delete', { kid_id: data.id }))
      if (action === 'kidCheckin') return check(await sb.rpc('kid_checkin', { kid_ids: data.kids, r: data.room || '' }))
      if (action === 'kidCalls') return check(await sb.rpc('kid_calls_list')) || []
      if (action === 'kidCall') { const l = check(await sb.rpc('kid_call', { n: String(data.num), r: data.room || '' })) || []; await pushInbox().catch(() => null); return l }
      if (action === 'kidCallClear') return check(await sb.rpc('kid_call_clear', { cid: data.id ?? null })) || []
      if (action === 'kidPickup') { const n = check(await sb.rpc('kid_pickup', { c: data.code })); await pushInbox().catch(() => null); return n }
      if (action === 'kidsRooms') return check(await sb.rpc('kids_rooms_set', { r: data.rooms }))
      // tłumaczenie na żywo
      // sprawozdania rady zboru
      if (action === 'councilList') return check(await sb.rpc('council_reports_list')) || { can: false, list: [] }
      if (action === 'councilSave') { const id = check(await sb.rpc('council_report_save', { rid: data.id ?? null, wk: data.week, its: data.items || [], nt: data.note || '', pub: !!data.published, notify: data.notify !== false })); if (data.published) await pushInbox().catch(() => null); return id }
      if (action === 'councilDelete') return check(await sb.rpc('council_report_delete', { rid: data.id }))
      if (action === 'tlInfo') return check(await sb.rpc('tl_info'))
      if (action === 'tlStart') return check(await sb.rpc('tl_start', { l: data.lang, nm: data.name || '' }))
      if (action === 'tlPing') return check(await sb.rpc('tl_ping', { sid: data.id, n: data.listeners || 0 }))
      if (action === 'tlResume') return check(await sb.rpc('tl_resume', { sid: data.id }))
      if (action === 'tlStop') return check(await sb.rpc('tl_stop', { sid: data.id }))
      if (action === 'tlLive') return check(await sb.rpc('tl_live')) || []
      if (action === 'tlMinistry') return check(await sb.rpc('tl_ministry_set', { mid: data.id, on_: !!data.on }))
      if (action === 'kidsMinistry') return check(await sb.rpc('kids_ministry_set', { mid: data.id, on_: !!data.on }))
      if (action === 'joinMinistry') return check(await sb.rpc('ministry_join', { mid: data.id }))
      if (action === 'leaveMinistry') return check(await sb.rpc('ministry_leave', { mid: data.id }))
      if (action === 'decideMinistry') return check(await sb.rpc('ministry_decide', { mid: data.id, who: data.who, accept: !!data.accept }))
      if (action === 'saveMinistry') return check(await sb.rpc('ministry_save', { mid: data.id, new_name: data.name || '', new_description: data.description || '', new_seeking: !!data.seeking, new_leaders: data.leaders || [] }))
      if (action === 'deleteMinistry') return check(await sb.rpc('ministry_delete', { mid: data.id }))
      // Zapisy na wydarzenia.
      if (action === 'signupBoard') return check(await sb.rpc('signup_board', { eid: data.id }))
      if (action === 'signupJoin') return { status: check(await sb.rpc('signup_join', { eid: data.id, new_adults: data.adults, new_children: data.children || 0, new_note: data.note || '' })) }
      if (action === 'signupLeave') return check(await sb.rpc('signup_leave', { eid: data.id }))
      if (action === 'signupPaid') return check(await sb.rpc('signup_paid', { eid: data.id, who: data.who, amount: data.amount }))
      if (action === 'signupDecide') return { status: check(await sb.rpc('signup_decide', { eid: data.id, who: data.who, decision: data.decision })) }
      // Role (oprócz Administratora) i moduły dla konkretnych osób (role-moduly.sql) — zmienia administrator.
      if (action === 'rankSave') return check(await sb.rpc('rank_save', { rid: data.id || '', rname: data.name, edit: !!data.edit, council: !!data.council, protocols: !!data.protocols, approve: !!data.approve }))
      if (action === 'rankDelete') return check(await sb.rpc('rank_delete', { rid: data.id }))
      if (action === 'myModules') return check(await sb.rpc('my_modules')) || []
      if (action === 'modulePeople') return check(await sb.rpc('module_people_all')) || []
      if (action === 'modulePeopleSet') return check(await sb.rpc('module_people_set', { mod: data.module, emails: data.emails || [] }))
      // ASB: statystyki większych wydarzeń — rejestr wydarzeń, reklam Meta i ustawienia miasta (asb-statystyki.sql).
      if (action === 'asbStats') {
        const [events, ads, cities, fbEvents, meetings] = await Promise.all([sb.from('asb_stat_events').select('*').order('date'), sb.from('asb_ads').select('*').order('date'), sb.from('asb_stat_cities').select('*'),
          sb.from('asb_fb_events').select('*').order('start_time'), sb.from('asb_meetings').select('id,season,date,kind,topic,attendance,place').order('date')].map(q => q.then(check)))
        const day = d => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null)
        const num = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^(cost_(?!status)|spent$)/.test(k) ? Number(v) : v]))
        return { events: (events || []).map(e => ({ ...num(e), date: day(e.date) })), ads: (ads || []).map(a => ({ ...num(a), date: day(a.date) })), cities: cities || [],
          fbEvents: (fbEvents || []).map(e => ({ ...e, start_time: e.start_time instanceof Date ? e.start_time.toISOString() : e.start_time })), meetings: (meetings || []).map(m => ({ ...m, date: day(m.date) })) }
      }
      // Facebook: ustawienia miasta (strona, konto reklamowe), token Meta (zapisywany w zamkniętej tabeli — aplikacja widzi
      // tylko końcówkę) i pobranie danych przez funkcję serwerową Supabase „meta” (supabase/functions/meta).
      if (action === 'asbFbToken') return check(await sb.rpc('asb_fb_token_set', { c: data.city, t: data.token || '' }))
      if (action === 'asbCityFb') return check(await sb.from('asb_stat_cities').upsert({ id: data.id, fb_page: (data.fb_page || '').trim(), fb_ad_account: (data.fb_ad_account || '').trim(), grafik: !!data.grafik }))
      if (action === 'asbFbFetch') {
        const res = await fetch(config.supabaseUrl + '/functions/v1/meta', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: config.supabaseKey, Authorization: 'Bearer ' + (session?.access_token || '') }, body: JSON.stringify({ city: data.city }) })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw Object.assign(new Error(body.error || 'Facebook nie odpowiedział (' + res.status + ').'), { setup: !!body.setup })
        return body
      }
      // zapis pobranych danych: istniejące reklamy — tylko liczby z Meta (przypisanie i uwagi zostają), nowe — dopisane
      if (action === 'asbFbStore') {
        const now = new Date().toISOString()
        for (const u of data.updates || []) check(await sb.from('asb_ads').update({ ...u.row, synced: now }).eq('id', u.id))
        if ((data.inserts || []).length) check(await sb.from('asb_ads').upsert(data.inserts.map(r => ({ ...r, synced: now, updated_by: 'Facebook' }))))
        if ((data.events || []).length) check(await sb.from('asb_fb_events').upsert(data.events.map(e => ({ ...e, city: data.city, synced: now }))))
        check(await sb.from('asb_stat_cities').upsert({ id: data.city, fb_synced: now, fb_followers: data.followers ?? null, ig_followers: data.igFollowers ?? null }))
        return now
      }
      // Mapa KNS (mapa.sql): podpis i osiedle/gmina, bez adresów; „mine” — wpis zalogowanej osoby (lista właścicieli nie wychodzi z bazy do widoku)
      if (action === 'mapLoad') { const uid = session?.user?.id; return (check(await sb.from('kns_map').select('id,label,area,place,owners')) || []).map(r => ({ id: r.id, label: r.label, area: r.area, place: r.place || '', mine: (r.owners || []).includes(uid) })) }
      if (action === 'mapMe') return check(await sb.rpc('kns_map_me', { lbl: data.label, ar: data.area, pl: data.place || '' }))
      if (action === 'mapUpdate') return check(await sb.from('kns_map').update({ label: data.label.trim(), area: data.area, place: (data.place || '').trim(), updated: new Date().toISOString() }).eq('id', data.id))
      if (action === 'mapDelete') return check(await sb.from('kns_map').delete().eq('id', data.id))
      // Grupki domowe na Mapie KNS (grupki.sql)
      if (action === 'groupsLoad') return check(await sb.rpc('kns_groups_load')) || []
      if (action === 'linksLoad') return check(await sb.rpc('kns_links_load')) || []
      if (action === 'linksSave') return check(await sb.rpc('kns_links_save', { items: (data.items || []).map(l => ({ name: l.name, url: l.url, note: l.note || '', pub: !!l.pub })) }))
      // kody QR do linków (kody-qr.sql)
      if (action === 'qrList') return check(await sb.rpc('qr_links_list')) || []
      if (action === 'qrSave') return check(await sb.rpc('qr_link_save', { code: data.id || null, nm: data.name || '', link: data.url, until: data.expires || null }))
      if (action === 'qrDelete') return check(await sb.rpc('qr_link_delete', { code: data.id }))
      if (action === 'groupSave') return check(await sb.rpc('kns_group_save', { gid: data.id || '', nm: data.name, ar: data.area, pl: data.place || '', dy: data.day || '', tm: data.time || '', ldrs: data.leaders || null, ab: data.about || '', ln: data.link || '' }))
      if (action === 'groupMessage') return check(await sb.rpc('kns_group_message', { gid: data.id, t: data.text }))
      // tygodnie tematyczne (tygodnie.sql)
      if (action === 'themes') return check(await sb.rpc('theme_board'))
      if (action === 'themeSave') return check(await sb.rpc('theme_save', { tid: data.id || null, v: data.v, notify: !!data.notify }))
      if (action === 'themeDelete') return check(await sb.rpc('theme_delete', { tid: data.id }))
      if (action === 'themeSign') return check(await sb.rpc('theme_sign', { tid: data.id, ds: data.days, sl: data.slot, joining: !!data.join }))
      if (action === 'themeIntention') return check(await sb.rpc('theme_intention_add', { tid: data.id, d: data.day || null, t: data.text, hide: !!data.anon, as_org: !!data.org }))
      if (action === 'themeIntentionDelete') return check(await sb.rpc('theme_intention_delete', { iid: data.id }))
      if (action === 'groupDelete') return check(await sb.rpc('kns_group_delete', { gid: data.id }))
      if (action === 'groupJoin') return check(await sb.rpc('kns_group_join', { gid: data.id, joining: !!data.join }))
      // Ankiety ASB z kodem QR (asb-ankiety.sql): organizator tworzy, goście wypełniają na /ankieta?t=<token>.
      if (action === 'asbSurveys') {
        const [surveys, answers] = await Promise.all([sb.from('asb_surveys').select('*').order('created', { ascending: false }), sb.from('asb_survey_answers').select('survey,answers,created').order('created', { ascending: false })].map(q => q.then(check)))
        const iso = d => (d instanceof Date ? d.toISOString() : d)
        return { surveys: (surveys || []).map(x => ({ ...x, created: iso(x.created) })), answers: (answers || []).map(x => ({ ...x, created: iso(x.created) })) }
      }
      if (action === 'asbSurveySave') {
        const row = { id: data.id, city: data.city, event_id: data.event_id || null, title: data.title, intro: data.intro || '', questions: data.questions || [], open: data.open !== false }
        if (data._new) Object.assign(row, { created_by: who() })
        check(await sb.from('asb_surveys').upsert(row))
        return (check(await sb.from('asb_surveys').select('token').eq('id', data.id)) || [])[0]?.token || ''
      }
      if (action === 'asbSurveyDelete') return check(await sb.from('asb_surveys').delete().eq('id', data.id))
      if (action === 'asbStatSave') { const row = Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('_'))); return check(await sb.from('asb_stat_events').upsert({ ...row, updated: new Date().toISOString(), updated_by: who() })) }
      if (action === 'asbStatDelete') return check(await sb.from('asb_stat_events').delete().eq('id', data.id))
      if (action === 'asbAdSave') { const row = Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('_'))); return check(await sb.from('asb_ads').upsert({ ...row, updated: new Date().toISOString(), updated_by: who() })) }
      if (action === 'asbAdDelete') return check(await sb.from('asb_ads').delete().eq('id', data.id))
      if (action === 'asbCitySave') return check(await sb.from('asb_stat_cities').upsert({ id: data.id, regular_goal: data.regular_goal, actions: data.actions || [], texts: data.texts || {}, updated: new Date().toISOString() }))
      // ASB: grafik spotkań i lista pomysłów (ranga „ASB” albo administrator — pilnuje baza).
      if (action === 'asbLoad') {
        const [meetings, ideas, votes] = await Promise.all([sb.from('asb_meetings').select('*').order('sort').then(check), sb.from('asb_ideas').select('*').order('created').then(check),
          sb.from('asb_idea_votes').select('idea,person').then(r => r.error ? [] : r.data || [])]) // głosy na pomysły (asb.sql)
        const uidMe = session?.user?.id
        const day = d => (d instanceof Date ? d.toISOString().slice(0, 10) : d || null) // data zawsze jako 'RRRR-MM-DD'
        return { meetings: (meetings || []).map(m => ({ ...m, date: day(m.date), reminded: m.reminded instanceof Date ? m.reminded.toISOString() : m.reminded })), ideas: (ideas || []).map(i => ({ ...i, votes: votes.filter(v => v.idea === i.id).length, voted: votes.some(v => v.idea === i.id && v.person === uidMe) })) }
      }
      if (action === 'asbSave') { const row = Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('_'))); return check(await sb.from('asb_meetings').upsert({ ...row, updated: new Date().toISOString(), updated_by: who() })) }
      // Przypomnienie: dzwonek dla wszystkich z rangą ASB, a kto włączył — także telefon.
      if (action === 'asbRemind') { const n = check(await sb.rpc('asb_remind', { meeting: data.id })); await pushInbox(); return n }
      if (action === 'bandPeople') return check(await sb.rpc('band_people'))
      if (action === 'asbPeople') return check(await sb.rpc('asb_people'))
      // Cele wsparcia: część dziesięciny na wybrany cel, potwierdzana co miesiąc (cele.sql).
      // Dane do przelewu dziesięciny (konto, odbiorca, BLIK) — zmienia administrator.
      if (action === 'support') return (check(await sb.from('site_settings').select('value').eq('key', 'wsparcie')) || [])[0]?.value || {}
      if (action === 'setSupport') return check(await sb.rpc('set_site_setting', { k: 'wsparcie', v: { account: data.account || '', name: data.name || '', title: data.title || '', blik: data.blik || '' } }))
      // wybory i głosowania (wybory.sql)
      if (action === 'elections') return check(await sb.rpc('elections_overview')) || []
      if (action === 'canElections') return !!check(await sb.rpc('can_run_elections'))
      if (action === 'electionPeople') return check(await sb.rpc('election_people')) || []
      if (action === 'electionSave') return check(await sb.rpc('election_save', { e: data.e }))
      if (action === 'electionsTick') return check(await sb.rpc('elections_tick'))
      if (action === 'electionNominate') return check(await sb.rpc('election_nominate', { e: data.e, who: data.who || null, withdraw: !!data.withdraw, label: data.label || null }))
      if (action === 'electionReview') return check(await sb.rpc('election_review', { c: data.c, ok: data.ok }))
      if (action === 'electionStatus') return check(await sb.rpc('election_status', { e: data.e, s: data.s }))
      // pytania (Q&A) do wydarzenia (supabase/pytania.sql)
      if (action === 'qaInfo') return check(await sb.rpc('qa_info', { eid: data.id }))
      if (action === 'qaRemove') return check(await sb.rpc('qa_remove', { eid: data.id }))
      if (action === 'qaExport') return check(await sb.rpc('qa_public', { t: data.token, v: null }))
      if (action === 'qaSetup') return check(await sb.rpc('qa_setup', { eid: data.id, on_: data.open !== false, mods: data.mods || null }))
      // prośby o ogłoszenie na nabożeństwie (supabase/prosby-ogloszen.sql)
      if (action === 'stageList') { const r = check(await sb.rpc('stage_req_list', { since: data?.since || null })) || {}; return { list: r.list || [], host: !!r.host } }
      if (action === 'stageAdd') { const id = check(await sb.rpc('stage_req_add', { d: data.date, t: data.text || '', ann: data.ann || null })); pushInbox(); return { id } }
      if (action === 'stageReview') { const r = check(await sb.rpc('stage_req_review', { rid: data.id, ok: !!data.ok, t: data.text || null })); pushInbox(); return r }
      if (action === 'stageMark') return check(await sb.rpc('stage_req_mark', { rid: data.id, on_: !!data.done }))
      if (action === 'stageDelete') return check(await sb.rpc('stage_req_delete', { rid: data.id }))
      if (action === 'bugReport') return check(await sb.rpc('bug_report', { t: data.title, b: data.body || '', pg: data.page || '', dev: data.device || '' }))
      if (action === 'bugsList') return { list: check(await sb.rpc('bugs_list')) || [], backlog: !!check(await sb.rpc('can_backlog')) }
      if (action === 'bugUpdate') return check(await sb.rpc('bug_update', { bid: data.id, st: data.status ?? null, who: data.assignee || null, nt: data.note ?? null, unassign: !!data.unassign }))
      if (action === 'backlogPeople') return check(await sb.rpc('backlog_people')) || []
      if (action === 'checkin') return check(await sb.rpc('event_checkin', { eid: data.id, on_: data.on !== false, code: data.code || null }))
      // wpisy pod wydarzeniem i osoby zarządzające (wydarzenia-wpisy.sql)
      if (action === 'eventFeed') return check(await sb.rpc('event_feed', { eid: data.id }))
      if (action === 'eventPostAdd') return check(await sb.rpc('event_post_add', { eid: data.id, body: data.text }))
      if (action === 'eventPostRemove') return check(await sb.rpc('event_post_remove', { pid: data.id }))
      if (action === 'eventManagerSet') return check(await sb.rpc('event_manager_set', { eid: data.id, pid: data.person, on_: data.on !== false }))
      if (action === 'eventManagerCandidates') return check(await sb.rpc('event_manager_candidates', { eid: data.id }))
      if (action === 'codeReset') return check(await sb.rpc('event_code_reset', { eid: data.id }))
      if (action === 'attendance') return check(await sb.rpc('event_attendance_info', { eid: data.id }))
      if (action === 'electionVote') return check(await sb.rpc('election_vote', { e: data.e, choices: data.choices }))
      if (action === 'electionRemove') return check(await sb.rpc('election_remove', { e: data.e }))
      // Miejsce na dane (miejsce.sql): rozmiar bazy i pliki; usuwanie i pobieranie przez Storage API (reguły koszy)
      if (action === 'storageUsage') return check(await sb.rpc('storage_usage'))
      if (action === 'storageRemove') {
        const { data: gone, error } = await sb.storage.from(data.bucket).remove(data.names)
        if (error) throw new Error(error.message)
        const names = (gone || []).map(f => f.name)
        // plik materiału znika razem z wpisem, inaczej w Materiałach zostałby martwy link
        if (data.bucket === 'protokoly' && names.length) check(await sb.from('protocols').delete().in('data->>file', names))
        return names.length
      }
      // podglądy (miniatury) wielu plików naraz: { nazwa: adres }
      if (action === 'storageUrls') {
        if (data.bucket === 'ogloszenia') return Object.fromEntries(data.names.map(n => [n, sb.storage.from(data.bucket).getPublicUrl(n).data.publicUrl]))
        const { data: list, error } = await sb.storage.from(data.bucket).createSignedUrls(data.names, 3600)
        if (error) throw new Error(error.message)
        return Object.fromEntries((list || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]))
      }
      if (action === 'storageUrl') {
        if (data.bucket === 'ogloszenia') return sb.storage.from(data.bucket).getPublicUrl(data.name).data.publicUrl
        const { data: s, error } = await sb.storage.from(data.bucket).createSignedUrl(data.name, 600, { download: true })
        if (error) throw new Error(error.message)
        return s.signedUrl
      }
      // Prośby modlitewne (modlitwa.sql)
      if (action === 'prayers') return check(await sb.rpc('prayer_board'))
      if (action === 'prayerAdd') return check(await sb.rpc('prayer_add', { t: data.text, nm: data.name || '', ct: data.contact || '', sh: !!data.share }))
      if (action === 'prayerPray') return check(await sb.rpc('prayer_pray', { rid: data.id }))
      if (action === 'prayerStatus') return check(await sb.rpc('prayer_status', { rid: data.id, st: data.status }))
      if (action === 'prayerFocus') return check(await sb.rpc('prayer_focus_now')) || []
      if (action === 'prayerFocusSet') return check(await sb.rpc('prayer_focus_set', { sc: data.scope, t: data.text }))
      if (action === 'prayerFocusRemove') return check(await sb.rpc('prayer_focus_remove', { fid: data.id }))
      if (action === 'prayerRemove') return check(await sb.rpc('prayer_remove', { rid: data.id }))
      // Ankiety (ankiety.sql)
      if (action === 'surveys') return check(await sb.rpc('survey_board'))
      if (action === 'surveySave') return check(await sb.rpc('survey_save', { s: data }))
      if (action === 'surveyAnswer') return check(await sb.rpc('survey_answer', { sid: data.id, answers: data.answers }))
      if (action === 'surveyResults') return check(await sb.rpc('survey_results', { sid: data.id }))
      if (action === 'surveyStatus') return check(await sb.rpc('survey_status', { sid: data.id, st: data.status }))
      if (action === 'surveyRemove') return check(await sb.rpc('survey_remove', { sid: data.id }))
      // Wydawka (wydawka.sql)
      if (action === 'giveaways') return check(await sb.rpc('giveaway_board')) || []
      if (action === 'giveawaySave') return check(await sb.rpc('giveaway_save', { gid: data.id, new_title: data.title || '', new_description: data.description || '', new_place: data.place || '', new_items: (data.items || []).map(i => ({ id: i.id || '', title: i.title || '', image: i.image || '', qty: +i.qty || 1 })), new_closed: !!data.closed }))
      if (action === 'giveawayDelete') return check(await sb.rpc('giveaway_delete', { gid: data.id }))
      // zapisy na konkretny przedmiot (id przedmiotu)
      if (action === 'giveawayClaim') return check(await sb.rpc('giveaway_claim', { iid: data.item, new_note: data.note || '' }))
      if (action === 'giveawayUnclaim') return check(await sb.rpc('giveaway_unclaim', { iid: data.item }))
      if (action === 'giveawayDrop') return check(await sb.rpc('giveaway_drop', { iid: data.item, who: data.who }))
      if (action === 'giveawayGiven') return check(await sb.rpc('giveaway_given', { iid: data.item, who: data.who, val: !!data.val }))
      if (action === 'goals') return check(await sb.rpc('goals_overview')) || []
      if (action === 'pledgeStatus') return check(await sb.rpc('tithe_status')) || {}
      if (action === 'titheSet') return check(await sb.rpc('tithe_set', { amt: data.amt }))
      if (action === 'allocationSet') return check(await sb.rpc('allocation_set', { g: data.g, amt: data.amt }))
      if (action === 'goalShareSet') return check(await sb.rpc('goal_share_set', { p: data.p }))
      if (action === 'canGoals') return !!check(await sb.rpc('can_manage_goals'))
      if (action === 'goalPeople') return check(await sb.rpc('goal_people', { g: data.g })) || []
      if (action === 'saveGoal') {
        const g = data.goal
        return check(await sb.from('goals').upsert({ id: g.id, title: g.title, description: g.description || '', target: g.target, ends: g.ends || null, kind: g.kind || 'monthly', image: g.image || '', closed: !!g.closed }))
      }
      if (action === 'removeGoal') return check(await sb.from('goals').delete().eq('id', data.id))
      // Przeczytane ogłoszenia — na koncie, więc „Nowe” znika na każdym urządzeniu.
      if (action === 'seenAnns') return (check(await sb.from('seen_announcements').select('ann_id')) || []).map(x => x.ann_id)
      if (action === 'markSeen') return check(await sb.rpc('mark_seen', { ids: data.ids || [] }))
      // Wiadomość do rang i służb: wpisy w dzwonku robi baza, telefony — /api/push { inbox: true }.
      if (action === 'broadcastOptions') return check(await sb.rpc('broadcast_options'))
      if (action === 'broadcast') {
        const count = check(await sb.rpc('broadcast_send', { title: data.title, body: data.body || '', url: data.url || '', ranks: data.ranks || [], ministries: data.ministries || [] }))
        const out = await pushInbox()
        return { count, sent: out?.sent || 0 }
      }
      if (action === 'asbDelete') return check(await sb.from('asb_meetings').delete().eq('id', data.id))
      if (action === 'asbIdea') return check(await sb.from('asb_ideas').upsert({ id: data.id, author: data.author || '', topic: data.topic }))
      if (action === 'asbIdeaVote') return check(await sb.rpc('asb_idea_vote', { i: data.id, v: !!data.on }))
      if (action === 'asbIdeaDelete') return check(await sb.from('asb_ideas').delete().eq('id', data.id))
      if (action === 'addToMinistry') return check(await sb.rpc('ministry_add', { mid: data.id, who: data.who }))
      if (action === 'ministryPeople') return { people: check(await sb.rpc('ministry_people')) || [] }
      if (action === 'memberNames') return { people: check(await sb.rpc('member_names')) || [] }
      if (action === 'calendarToken') return { token: check(await sb.rpc('my_calendar_token', { renew: !!data.renew })) }
      if (action === 'setMailPrefs') return { person: view(check(await sb.rpc('set_mail_prefs', { prefs: data.prefs || {} }))) }
      if (action === 'setNewsletter') return { person: view(check(await sb.rpc('set_newsletter', { enabled: !!data.on }))) }
      throw new Error('Nieznane polecenie.')
    },
  }

  return {
    demo: false,
    backend: 'supabase',
    api,
    ready,
    signedIn: () => !!session,
    account: () => who(),
    accessToken: () => session?.access_token || '',
    hasDrive: () => true, // dane są w bazie — Dysk tylko do załączników
    // Logowanie Google przez Supabase: strona przechodzi do Google i wraca już zalogowana.
    async signIn(choose = false) {
      if (desk) { desk.login(); await new Promise(() => {}) } // logowanie robi aplikacja, potem strona się przeładuje
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: {
        redirectTo: location.origin + '/',
        queryParams: choose || !who() ? { prompt: 'select_account' } : { login_hint: who() },
      } })
      if (error) throw toError(error)
      await new Promise(() => {}) // czekamy na przejście do Google
    },
    // Logowanie przez Facebooka (dostawca włączony w Supabase: Authentication → Providers → Facebook)
    async signInFacebook() {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'facebook', options: { redirectTo: location.origin + '/', scopes: 'email' } })
      if (error) throw toError(error)
      await new Promise(() => {}) // czekamy na przejście do Facebooka
    },
    // Logowanie przyciskiem Google na stronie: bilet Google → baza (okno Google pokazuje adres strony, nie bazy)
    // nonce — surowy kod jednorazowy (Google dostał jego skrót SHA-256); baza sprawdza, że pasują
    async signInToken(token, nonce = '') {
      const { data, error } = await sb.auth.signInWithIdToken({ provider: 'google', token, ...(nonce ? { nonce } : {}) })
      if (error) throw toError(error)
      session = data?.session || null
    },
    // Logowanie e-mailem i hasłem (Supabase: Authentication → Providers → Email). Nowe konto: link potwierdzający na maila,
    // po kliknięciu — prośba o dostęp jak przy Google (supabase/haslo.sql). Hasło do istniejącego konta Google — „Nie pamiętam hasła”.
    async signInPassword(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email: String(email).trim(), password })
      if (error) throw passError(error)
      session = data?.session || null
    },
    async signUpPassword(email, password, name) {
      const { data, error } = await sb.auth.signUp({ email: String(email).trim(), password, options: { data: { full_name: String(name || '').trim() }, emailRedirectTo: location.origin + '/' } })
      if (error) throw passError(error)
      if (data?.session) { session = data.session; return { done: true } } // potwierdzanie adresu wyłączone w bazie
      // adres już ma konto (np. Google) — baza nie zdradza tego wprost: brak tożsamości
      return { exists: Array.isArray(data?.user?.identities) && !data.user.identities.length }
    },
    async resetPassword(email) {
      const { error } = await sb.auth.resetPasswordForEmail(String(email).trim(), { redirectTo: location.origin + '/?haslo=nowe' })
      if (error) throw passError(error)
    },
    async setPassword(password) {
      const { error } = await sb.auth.updateUser({ password })
      if (error) throw passError(error)
    },
    // link „ustaw nowe hasło” z maila: sesja odzyskiwania — strona pokazuje pole na nowe hasło
    onRecovery(cb) { sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') cb() }); fromLink.then(() => { if (link?.type === 'recovery' && !link.error) cb() }) },
    // wynik linku z maila (po wczytaniu strony): { type, error } albo null
    linkResult: () => fromLink.then(() => link),
    forget() { session = null; sb.auth.signOut({ scope: 'local' }).catch(() => {}) },
    signOut() { session = null; sb.auth.signOut({ scope: 'local' }).catch(() => {}); files?.signOut(); desk?.logout() },

    // Pierwsze wczytanie: tylko to, co widać od razu — nabożeństwa z ostatnich 120 dni i przyszłe, wydarzenia,
    // ogłoszenia, szablony. Pieśni (z tekstami) i starsze nabożeństwa — loadRest(), już po pokazaniu strony.
    async load() {
      const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10)
      const [services, events, tpl, news] = await Promise.all([
        all(() => sb.from('services').select('data,updated').or(`date.gte.${since},date.is.null`).order('id')),
        all(() => sb.from('events').select('data,updated,status,created_by').or(`date.gte.${since},date.is.null`).order('id')),
        sb.from('templates').select('types,updated').eq('id', 'main').then(check),
        all(() => sb.from('announcements').select('data,audience,updated,status,created_by').order('id')),
      ])
      return {
        // „updated” z kolumny — rekordy dodane wprost w bazie mogą go nie mieć w danych (inaczej każdy zapis byłby „konfliktem”)
        services: services.map(withUpdated), songs: null, events: events.map(withMeta),
        templates: tpl[0]?.types || null, templatesUpdated: tpl[0]?.updated || 0,
        announcements: news.map(r => ({ ...withMeta(r), audience: r.audience })),
      }
    },
    async loadRest() {
      const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10)
      const [songs, older] = await Promise.all([
        songsList(),
        all(() => sb.from('services').select('data,updated').lt('date', since).order('id')),
      ])
      return { songs, services: older.map(withUpdated) }
    },
    async save(payload, base = 0, force = false) {
      const s = payload.service
      await guardNewer('services', s.id, base, force, 'to nabożeństwo')
      check(await sb.from('services').upsert({ id: s.id, date: day(s.date), data: s, updated: s.updated || Date.now(), updated_by: s.updatedBy || who() }))
    },
    async remove(id) { check(await sb.from('services').delete().eq('id', id)) },
    async saveSongs(change, base = 0, force = false) {
      const id = change.song?.id || change.remove
      if (change.song) {
        let remote
        try { remote = await guardNewer('songs', id, base, force, 'tę pieśń') } catch (e) {
          if (e.conflict) e.remote = { id, number: e.row.number, title: e.row.title, text: e.row.text, chords: e.row.chords, meta: e.row.meta, updated: e.row.updated }
          throw e
        }
        const s = change.song
        check(await sb.from('songs').upsert({ id, number: s.number || '', title: s.title, text: s.text || '', chords: s.chords || {}, meta: s.meta || {}, updated: Math.max(Date.now(), (remote?.updated || 0) + 1), deleted: false }))
      } else {
        check(await sb.from('songs').update({ deleted: true, updated: Date.now() }).eq('id', id))
      }
      return songsList()
    },
    // telefon przechodzi na zalogowane konto (także po zmianie konta na tym samym telefonie) — push_claim
    async savePush(id, data) { check(await sb.rpc('push_claim', { did: id, d: data })) },
    // sygnały kamery jako powiadomienie (kamera-push.sql) — ten telefon włącza / wyłącza, sprawdza
    async cuePhone(id, on) { return check(await sb.rpc('cue_phone_set', { did: id, turn_on: !!on })) },
    async cuePhoneOn(id) { return !!check(await sb.rpc('cue_phone_on', { did: id })) },
    async removePush(id) { check(await sb.from('push_devices').delete().eq('id', id)) },

    async saveEvent(ev, base = 0, force = false) {
      await guardNewer('events', ev.id, base, force, 'to wydarzenie')
      const { status, mine, ...data } = ev
      check(await sb.from('events').upsert({ id: ev.id, type: ev.type || 'inne', date: day(ev.date), is_public: (ev.ministries || []).length ? false : ev.public ?? null, ministries: ev.ministries || [], data, ...(status ? { status } : {}), updated: ev.updated || Date.now(), updated_by: ev.updatedBy || who() }))
    },
    async removeEvent(id) { check(await sb.from('events').delete().eq('id', id)) },
    async saveTemplates(types, base = 0, force = false) {
      await guardNewer('templates', 'main', base, force, 'szablony')
      const updated = Date.now()
      check(await sb.from('templates').upsert({ id: 'main', types, updated, updated_by: who() }))
      return updated
    },
    // Biblioteka protokołów: wszystkie, które ta osoba może zobaczyć (członkowskie; rady — tylko rada).
    async loadProtocols() {
      return (await all(() => sb.from('protocols').select('data,kind,event_id,ministries,updated').order('id'))).map(r => ({ ...r.data, kind: r.kind, ministries: r.ministries || [], eventId: r.event_id || '', updated: Math.max(r.data?.updated || 0, r.updated || 0) }))
    },
    // Plik protokołu: prywatny kosz „protokoly”; link ważny godzinę.
    async uploadProtocolFile(file) {
      const ext = ((file.name.match(/\.(\w+)$/) || [])[1] || 'pdf').toLowerCase()
      const path = crypto.randomUUID() + '.' + ext
      const { error } = await sb.storage.from('protokoly').upload(path, file, { contentType: file.type || 'application/octet-stream' })
      if (error) throw new Error('Nie udało się wysłać pliku: ' + error.message)
      return path
    },
    async protocolUrl(path) {
      const { data, error } = await sb.storage.from('protokoly').createSignedUrl(path, 3600)
      if (error) throw new Error('Nie udało się otworzyć pliku protokołu: ' + error.message)
      return data.signedUrl
    },
    // Załączniki spotkań ASB (rozważanie): prywatny kosz „asb”; link ważny godzinę.
    async uploadAsbFile(file) {
      const ext = ((file.name.match(/\.(\w+)$/) || [])[1] || 'bin').toLowerCase()
      const path = crypto.randomUUID() + '.' + ext
      const { error } = await sb.storage.from('asb').upload(path, file, { contentType: file.type || 'application/octet-stream' })
      if (error) throw new Error('Nie udało się wysłać pliku: ' + error.message)
      return path
    },
    // zdjęcia z ostatniego nabożeństwa (lista ze skryptu Google) — linki ważne godzinę, tylko dla członków
    async servicePhotos() {
      const v = (check(await sb.from('site_settings').select('value').eq('key', 'zdjecia')) || [])[0]?.value
      if (!v?.files?.length) return null
      const { data, error } = await sb.storage.from('zdjecia').createSignedUrls(v.files, 3600)
      if (error) return null
      return { ...v, urls: (data || []).map(x => x.signedUrl).filter(Boolean) }
    },
    async asbFileUrl(path) {
      const { data, error } = await sb.storage.from('asb').createSignedUrl(path, 3600)
      if (error) throw new Error('Nie udało się otworzyć pliku: ' + error.message)
      return data.signedUrl
    },
    async removeAsbFile(path) { await sb.storage.from('asb').remove([path]).catch(() => {}) },
    async removeProtocolFile(path) { await sb.storage.from('protokoly').remove([path]).catch(() => {}) },
    async saveProtocol(p, base = 0, force = false) {
      await guardNewer('protocols', p.id, base, force, 'ten protokół')
      check(await sb.from('protocols').upsert({ id: p.id, kind: p.kind, ministries: p.kind === 'rada' ? [] : p.ministries || [], event_id: p.eventId || null, date: day(p.date), status: p.status || 'szkic', data: p, updated: p.updated || Date.now(), updated_by: p.updatedBy || who() }))
    },
    async removeProtocol(id) { check(await sb.from('protocols').delete().eq('id', id)) },
    async saveAnnouncement(item, base = 0, force = false) {
      await guardNewer('announcements', item.id, base, force, 'to ogłoszenie')
      const { audience, status, mine, ...data } = item
      check(await sb.from('announcements').upsert({ id: item.id, audience: audience || 'members', important: !!item.important, until: day(item.until), ministries: item.audience === 'council' ? [] : item.ministries || [], data, ...(status ? { status } : {}), updated: item.updated || Date.now(), updated_by: item.updatedBy || who() }))
    },
    async removeAnnouncement(item) { check(await sb.from('announcements').delete().eq('id', item.id)) },
    // Grafiki ogłoszeń: publiczny kosz „ogloszenia” w Supabase Storage (losowe nazwy plików).
    uploadImage(blob) { return this.uploadFile(blob, 'jpg') },
    async uploadFile(blob, ext) {
      const path = crypto.randomUUID() + '.' + String(ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
      const { error } = await sb.storage.from('ogloszenia').upload(path, blob, { contentType: blob.type || 'image/jpeg', cacheControl: '31536000' })
      if (error) throw new Error('Nie udało się wysłać pliku: ' + error.message)
      return sb.storage.from('ogloszenia').getPublicUrl(path).data.publicUrl
    },
    async removeImage(url) {
      const path = String(url || '').split('/ogloszenia/')[1]
      if (path) await sb.storage.from('ogloszenia').remove([path]).catch(() => {})
    },

    searchFiles: text => withFiles(() => files.searchFiles(text)),
    attachFromDrive: (svc, file, onProgress) => withFiles(() => files.attachFromDrive(svc, file, onProgress)),
    attachFromPhone: (svc, blob, onProgress) => withFiles(() => files.attachFromPhone(svc, blob, onProgress)),
    // dostęp do Dysku prosto z kliknięcia (okno Google otwarte później, po wyborze pliku, przeglądarka blokuje)
    filesReady: () => !!files?.hasDrive(),
    connectFiles: () => (files ? files.signIn(false, 'drive') : Promise.reject(new Error('Załączniki nie są dostępne.'))),

    // Jednorazowo (administrator): wszystko z plików na Dysku Google do bazy. Rekord, który w bazie jest
    // nowszy niż na Dysku, zostaje. Zwraca liczby przeniesionych rzeczy.
    async migrateFromDrive(step: (text: string) => void = () => {}) {
      if (!files) throw new Error('Brak dostępu do Dysku.')
      step('Łączę z Dyskiem Google…')
      if (!files.hasDrive()) await files.signIn(true, 'drive')
      step('Czytam dane z Dysku…')
      const d = await files.load()
      const protocols = []
      for (const kind of ['czlonkowskie', 'rada']) {
        try { protocols.push(...await files.loadProtocols(kind)) } catch (e) { if (e.auth) throw e }
      }
      const newer = async (table, rows) => {
        if (!rows.length) return rows
        const have = new Map((await all(() => sb.from(table).select('id,updated').order('id'))).map(r => [r.id, r.updated || 0]))
        return rows.filter(r => !have.has(r.id) || have.get(r.id) <= (r.updated || 0))
      }
      const put = async (table, rows) => {
        rows = await newer(table, rows)
        for (let i = 0; i < rows.length; i += 500) check(await sb.from(table).upsert(rows.slice(i, i + 500)))
        return rows.length
      }
      const counts: Record<string, number> = {}
      step('Przenoszę nabożeństwa…')
      counts.services = await put('services', d.services.map(s => ({ id: s.id, date: day(s.date), data: s, updated: s.updated || 0, updated_by: s.updatedBy || null })))
      step('Przenoszę pieśni…')
      counts.songs = await put('songs', d.songs.filter(s => s.id && s.title).map(s => ({ id: s.id, number: s.number || '', title: s.title, text: s.text || '', updated: s.updated || 0, deleted: false })))
      step('Przenoszę kalendarz, szablony, ogłoszenia i protokoły…')
      counts.events = await put('events', (d.events || []).map(e => ({ id: e.id, type: e.type || 'inne', date: day(e.date), is_public: e.public ?? null, data: e, updated: e.updated || 0, updated_by: e.updatedBy || null })))
      counts.templates = d.templates ? await put('templates', [{ id: 'main', types: d.templates, updated: d.templatesUpdated || 0, updated_by: null }]) : 0
      counts.announcements = await put('announcements', (d.announcements || []).map(a => { const { audience, ...data } = a; return { id: a.id, audience: audience || 'members', important: !!a.important, until: day(a.until), data, updated: a.updated || 0, updated_by: a.updatedBy || null } }))
      counts.protocols = await put('protocols', protocols.map(p => ({ id: p.id, kind: p.kind, event_id: p.eventId || null, date: day(p.date), status: p.status || 'szkic', data: p, updated: p.updated || 0, updated_by: p.updatedBy || null })))
      return counts
    },
  }
}
