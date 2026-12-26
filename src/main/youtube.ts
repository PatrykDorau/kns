// YouTube dla pulpitu streamu: logowanie kontem kanału kościoła (osobno od Dysku — kanał bywa na innym koncie
// albo koncie marki), stały klucz transmisji (jeden „strumień” wielokrotnego użytku — w OBS albo ATEM ustawia się go
// raz), transmisje (tworzenie z tytułem i opisem z nabożeństwa, zmiana, zakończenie) i stan sygnału.
// Interfejs: YouTube Data API v3 (w Google Cloud musi być włączony dla projektu klienta z google-config.cjs).
// Zależności z zewnątrz (dir, open, encrypt/decrypt), żeby test działał bez Electrona; KNS_YT_BASE — podstawiony serwer.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import CONFIG from './google-config'

const TEST_BASE = process.env.KNS_YT_BASE || ''
const API = (TEST_BASE || 'https://www.googleapis.com') + '/youtube/v3'
const TOKEN = TEST_BASE ? TEST_BASE + '/token' : 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/youtube'
const STREAM_TITLE = 'KNS Nabo — stały klucz'

// Który krok się nie udał (do komunikatu i dziennika).
const STEP = { channels: 'odczyt kanału', liveStreams: 'klucz transmisji', liveBroadcasts: 'transmisje', playlistItems: 'filmy kanału', liveChat: 'czat' }
const stepOf = p => STEP[(p.match(/^\/(\w+)/) || [])[1]] || 'YouTube'
// Błędy YouTube po ludzku (najczęstsze przy pierwszym ustawianiu).
function explain(status, data) {
  const reason = data?.error?.errors?.[0]?.reason || data?.error?.status || ''
  const msg = data?.error?.message || ''
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason + msg)) return 'W Google Cloud (projekt aplikacji) nie jest włączony „YouTube Data API v3” — włącz go i spróbuj ponownie.'
  if (/liveStreamingNotEnabled/i.test(reason)) return 'Na tym kanale nie są włączone transmisje na żywo — YouTube Studio → Transmisja na żywo (pierwsze włączenie trwa do 24 godzin).'
  if (/youtubeSignupRequired|noChannel/i.test(reason)) return 'To konto Google nie ma kanału YouTube — zaloguj się kontem (albo kontem marki) kanału kościoła.'
  if (/liveChatDisabled/i.test(reason)) return 'Czat jest wyłączony w tej transmisji.'
  if (/liveChatEnded/i.test(reason)) return 'Czat tej transmisji już się zakończył.'
  if (/liveChatNotFound/i.test(reason)) return 'Czat jeszcze nie działa — ruszy razem z transmisją.'
  if (/quotaExceeded|rateLimitExceeded/i.test(reason)) return 'Dzienny limit zapytań do YouTube się wyczerpał — spróbuj jutro.'
  if (/insufficientPermissions|forbidden/i.test(reason) || status === 403) return 'Brak uprawnień do tego kanału — zaloguj się kontem właściciela albo menedżera kanału.'
  if (/invalidScheduledStartTime/i.test(reason)) return 'YouTube planuje transmisje tylko na przyszłość — godzina tego nabożeństwa już minęła (albo jest za daleko). Do nadawania teraz użyj „Rozpocznij transmisję”.'
  if (status >= 500) return 'YouTube zgłosił błąd po swojej stronie („' + (msg || 'Internal error') + '”). Spróbuj ponownie za chwilę.'
  return msg || `YouTube odpowiedział błędem ${status}.`
}

export default function createYouTube({ dir, open, encrypt = s => Buffer.from(s), decrypt = b => b.toString() }) {
  const file = () => path.join(dir(), 'youtube-auth.bin')
  let auth = null // { refresh, access, expires, channel, channelId, streamId }
  try { auth = JSON.parse(decrypt(fs.readFileSync(file()))) } catch { auth = null }
  const save = () => fs.writeFileSync(file(), encrypt(JSON.stringify(auth)))
  // Dziennik błędów (bez tokenów i kluczy): youtube-bledy.txt w folderze danych aplikacji — do diagnozy.
  function logError(line) {
    try {
      const f = path.join(dir(), 'youtube-bledy.txt')
      const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').slice(-80).join('\n') : ''
      fs.writeFileSync(f, old + new Date().toISOString() + ' ' + line + '\n')
    } catch { /* dziennik nie jest konieczny */ }
  }
  const needLogin = () => Object.assign(new Error('Połącz aplikację z kanałem YouTube (logowanie wygasło albo nie było go).'), { needLogin: true })

  async function tokenRequest(params) {
    const res = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CONFIG.clientId, client_secret: CONFIG.clientSecret || '', ...params }) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(data.error_description || data.error || 'Logowanie nie powiodło się.'), { code: data.error })
    return data
  }
  async function accessToken() {
    if (!auth?.refresh) throw needLogin()
    if (auth.access && auth.expires > Date.now() + 60000) return auth.access
    let data
    try { data = await tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refresh }) } catch (e) {
      if (e.code === 'invalid_grant') { auth = null; fs.rmSync(file(), { force: true }); throw needLogin() }
      throw e
    }
    auth.access = data.access_token
    auth.expires = Date.now() + (Number(data.expires_in) || 3600) * 1000
    save()
    return auth.access
  }
  // Zapytanie do YouTube: 401 → nowy token; błąd po stronie Google (5xx) → do dwóch powtórek.
  async function call(method, pathAndQuery, body?, attempt = 0) {
    const token = await accessToken()
    const res = await fetch(API + pathAndQuery, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    if (res.status === 401 && attempt === 0) { auth.access = ''; return call(method, pathAndQuery, body, 1) }
    const data = res.status === 204 ? {} : await res.json().catch(() => ({}))
    if (res.status >= 500 && attempt < 2) {
      logError(`${method} ${pathAndQuery.split('?')[0]} ${res.status} ${data?.error?.message || ''} — powtarzam`)
      await new Promise(r => setTimeout(r, TEST_BASE ? 10 : 800 * (attempt + 1)))
      return call(method, pathAndQuery, body, attempt + 1)
    }
    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason || data?.error?.status || ''
      // przejście ponowione po 503 — pierwsze się udało; to nie błąd
      if (reason === 'redundantTransition' && attempt > 0) { const e: any = new Error('redundantTransition'); e.reason = reason; throw e }
      logError(`${method} ${pathAndQuery.split('?')[0]} ${res.status} ${reason} ${data?.error?.message || ''}`)
      const err: any = new Error(stepOf(pathAndQuery) + ': ' + explain(res.status, data)); err.reason = reason; throw err
    }
    return data
  }
  // Nazwa kanału (po zalogowaniu; błąd po stronie Google nie przekreśla logowania — spróbujemy później).
  async function loadChannel() {
    const ch = (await call('GET', '/channels?part=snippet&mine=true')).items?.[0]
    if (!ch) throw new Error('To konto Google nie ma kanału YouTube — wybierz konto (albo konto marki) kanału kościoła.')
    auth.channel = ch.snippet?.title || ''
    auth.channelId = ch.id
    save()
  }

  // Logowanie w przeglądarce (jak Dysk): zgoda Google → powrót na chwilowy adres 127.0.0.1.
  async function login() {
    let code = 'test', redirect = 'http://127.0.0.1', verifier = 'test'
    if (!TEST_BASE) {
      const b64 = buf => buf.toString('base64url')
      verifier = b64(crypto.randomBytes(32))
      const challenge = b64(crypto.createHash('sha256').update(verifier).digest())
      const state = b64(crypto.randomBytes(16))
      ;({ code, redirect } = await new Promise<any>((resolve, reject) => {
        let port = 0, done = false
        const server = http.createServer((req, res) => {
          const url = new URL(req.url, 'http://127.0.0.1')
          if (url.pathname !== '/' || done) { res.writeHead(404).end(); return }
          done = true
          const ok = url.searchParams.get('state') === state && url.searchParams.get('code')
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><meta charset="utf-8"><title>Kościół Na Skale</title>
<body style="font:18px system-ui;background:#1a1a1a;color:#f4f4f2;display:grid;place-items:center;height:90vh;text-align:center">
<div>${ok ? '<h2>Połączono z YouTube ✓</h2><p>Możesz zamknąć tę kartę i wrócić do aplikacji.</p>' : '<h2>Logowanie przerwane</h2><p>Wróć do aplikacji i spróbuj ponownie.</p>'}</div>`)
          clearTimeout(timer)
          server.close()
          ok ? resolve({ code: url.searchParams.get('code'), redirect: `http://127.0.0.1:${port}` })
            : reject(new Error(url.searchParams.get('error') === 'access_denied' ? 'Logowanie anulowane.' : 'Logowanie przerwane.'))
        })
        const timer = setTimeout(() => { server.close(); reject(new Error('Logowanie nie zostało dokończone w ciągu 5 minut.')) }, 5 * 60000)
        server.listen(0, '127.0.0.1', () => {
          port = (server.address() as any).port
          open('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
            client_id: CONFIG.clientId, redirect_uri: `http://127.0.0.1:${port}`, response_type: 'code', scope: SCOPE,
            code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent select_account', state,
          }))
        })
      }))
    }
    let data
    try { data = await tokenRequest({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect }) } catch (e) { logError('token ' + (e.code || '') + ' ' + e.message); throw e }
    auth = { refresh: data.refresh_token, access: data.access_token, expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 }
    save()
    try { await loadChannel() } catch (e) {
      if (/nie ma kanału/.test(e.message)) { logout(); throw e }
      throw e // zalogowane — nazwa kanału dojdzie przy następnym odświeżeniu
    }
    return status()
  }
  function logout() { auth = null; fs.rmSync(file(), { force: true }) }
  const status = () => ({ loggedIn: !!auth?.refresh, channel: auth?.channel || '', channelId: auth?.channelId || '' })

  // Stały klucz: strumień wielokrotnego użytku — ten sam w każdą niedzielę.
  const mapStream = s => ({ id: s.id, url: s.cdn?.ingestionInfo?.ingestionAddress || '', key: s.cdn?.ingestionInfo?.streamName || '',
    backupUrl: s.cdn?.ingestionInfo?.backupIngestionAddress || '', status: s.status?.streamStatus || '', health: s.status?.healthStatus?.status || '',
    // uwagi YouTube do odbieranego obrazu (np. za niska przepływność, brak klatek kluczowych)
    issues: (s.status?.healthStatus?.configurationIssues || []).map(i => ({ severity: i.severity || '', reason: i.reason || i.type || '', text: i.description || '' })) })
  async function streamKey() {
    if (auth?.streamId) {
      const s = (await call('GET', '/liveStreams?part=id,snippet,cdn,status&id=' + auth.streamId)).items?.[0]
      if (s) return mapStream(s)
    }
    const list = (await call('GET', '/liveStreams?part=id,snippet,cdn,status,contentDetails&mine=true&maxResults=50')).items || []
    let s = list.find(x => x.snippet?.title === STREAM_TITLE)
    if (!s) {
      s = await call('POST', '/liveStreams?part=id,snippet,cdn,status,contentDetails', {
        snippet: { title: STREAM_TITLE, description: 'Klucz transmisji aplikacji Kościoła Na Skale. Nie usuwaj.' },
        cdn: { ingestionType: 'rtmp', resolution: 'variable', frameRate: 'variable' },
        contentDetails: { isReusable: true },
      })
    }
    auth.streamId = s.id
    save()
    return mapStream(s)
  }

  const mapBroadcast = b => ({ id: b.id, title: b.snippet?.title || '', description: b.snippet?.description || '', start: b.snippet?.scheduledStartTime || '',
    status: b.status?.lifeCycleStatus || '', privacy: b.status?.privacyStatus || '', streamId: b.contentDetails?.boundStreamId || '', chatId: b.snippet?.liveChatId || '', url: 'https://youtu.be/' + b.id,
    autoStart: !!b.contentDetails?.enableAutoStart, autoStop: !!b.contentDetails?.enableAutoStop, monitor: !!b.contentDetails?.monitorStream?.enableMonitorStream })
  // Zaplanowane i trwające transmisje kanału (najbliższe na górze). Osobno „nadchodzące” i „trwające” — lista „mine”
  // zwraca też zakończone i po 25 pozycjach ucinała zaplanowane.
  async function broadcasts() {
    const get = st => call('GET', '/liveBroadcasts?part=id,snippet,status,contentDetails&broadcastType=all&maxResults=50&broadcastStatus=' + st).then(r => r.items || [])
    const [up, on] = await Promise.all([get('upcoming'), get('active')])
    const items: any[] = [...on, ...up].filter((b, i, a) => a.findIndex(x => x.id === b.id) === i)
    return items.map(b => ({ ...mapBroadcast(b), viewers: 0 })).filter(b => ['created', 'ready', 'testStarting', 'testing', 'liveStarting', 'live'].includes(b.status))
      .sort((a, b) => (a.start || '').localeCompare(b.start || ''))
  }
  // Nowa transmisja od razu połączona ze stałym kluczem; sama startuje, gdy przyjdzie obraz. Bez automatycznego końca:
  // YouTube kończyłby ją minutę po ustaniu obrazu, więc dłuższa przerwa w internecie zamykałaby transmisję.
  // Koniec robi przycisk „Zakończ” (endBroadcast).
  // Ustawienia jak w YouTube Studio: dvr (przewijanie wstecz), latency (opóźnienie), embed (odtwarzanie na innych stronach), kids
  // (dla dzieci), category, tags, playlist. Kategoria, tagi i playlista idą osobno, już na gotową transmisję — błąd z nich
  // nie kasuje jej, wraca w „warn”.
  async function createBroadcast({ title, description, start, privacy, kids = false, dvr = true, latency = 'normal', embed = true, category = '', tags = null, playlist = '' }: any) {
    const b = await call('POST', '/liveBroadcasts?part=id,snippet,status,contentDetails', {
      snippet: { title: String(title).slice(0, 100), description: String(description || '').slice(0, 5000), scheduledStartTime: start },
      status: { privacyStatus: privacy || 'public', selfDeclaredMadeForKids: !!kids },
      contentDetails: { enableAutoStart: true, enableAutoStop: false, enableDvr: dvr !== false, enableEmbed: embed !== false, latencyPreference: latency || 'normal', monitorStream: { enableMonitorStream: false } },
    })
    const s = await streamKey()
    const bound = await call('POST', `/liveBroadcasts/bind?part=id,snippet,status,contentDetails&id=${b.id}&streamId=${s.id}`)
    const warn = await extras({ id: b.id, category, tags, playlist })
    return { ...mapBroadcast(bound), ...(warn ? { warn } : {}) }
  }
  // Zmiana zaplanowanej transmisji. Pola, których nie podano, zostają (YouTube kasuje pominięte, więc wysyłamy obecne).
  async function updateBroadcast({ id, title, description, start, privacy, kids, dvr, latency, embed, category = '', tags = null, playlist = '' }: any) {
    const old = (await call('GET', '/liveBroadcasts?part=id,snippet,status,contentDetails&id=' + id)).items?.[0]
    const { boundStreamId, boundStreamLastUpdateTimeMs, enableLowLatency, ...cd } = old?.contentDetails || {}
    const next = { ...cd, ...(dvr != null ? { enableDvr: !!dvr } : {}), ...(embed != null ? { enableEmbed: !!embed } : {}), ...(latency ? { latencyPreference: latency } : {}) }
    if (next.latencyPreference === 'ultraLow') next.closedCaptionsType = 'closedCaptionsDisabled'
    const more = JSON.stringify(next) !== JSON.stringify(cd), forKids = kids ?? old?.status?.selfDeclaredMadeForKids
    const b = await call('PUT', '/liveBroadcasts?part=id,snippet,status' + (more ? ',contentDetails' : ''), {
      id, snippet: { title: String(title).slice(0, 100), description: String(description || '').slice(0, 5000), scheduledStartTime: start },
      status: { privacyStatus: privacy || 'public', ...(forKids != null ? { selfDeclaredMadeForKids: !!forKids } : {}) }, ...(more ? { contentDetails: next } : {}),
    })
    const warn = await extras({ id, category, tags, playlist })
    return { ...mapBroadcast(b), ...(warn ? { warn } : {}) }
  }
  async function extras({ id, category, tags, playlist }): Promise<string> {
    const bad: string[] = []
    if (category || tags) try {
      const v = (await call('GET', '/videos?part=snippet&id=' + encodeURIComponent(id))).items?.[0]
      if (!v) throw new Error('YouTube nie pokazał jeszcze filmu')
      const { title, description, categoryId, tags: was, defaultLanguage, defaultAudioLanguage } = v.snippet
      await call('PUT', '/videos?part=snippet', { id, snippet: { title, description, categoryId: category || categoryId, tags: tags || was || [], ...(defaultLanguage ? { defaultLanguage } : {}), ...(defaultAudioLanguage ? { defaultAudioLanguage } : {}) } })
    } catch (e) { bad.push('kategoria i tagi (' + e.message + ')') }
    if (playlist) try {
      const there = (await call('GET', '/playlistItems?part=id&maxResults=1&playlistId=' + encodeURIComponent(playlist) + '&videoId=' + encodeURIComponent(id))).items?.length
      if (!there) await call('POST', '/playlistItems?part=snippet', { snippet: { playlistId: playlist, resourceId: { kind: 'youtube#video', videoId: id } } })
    } catch (e) { bad.push('playlista (' + e.message + ')') }
    return bad.length ? 'Transmisja jest na YouTube, ale nie ustawiły się: ' + bad.join(', ') + '.' : ''
  }
  // Wszystkie ustawienia transmisji (do edycji) i ostatnia zakończona (opis i ustawienia na następny raz).
  async function details(id) {
    const [b, v] = await Promise.all([call('GET', '/liveBroadcasts?part=id,snippet,status,contentDetails&id=' + encodeURIComponent(id)), call('GET', '/videos?part=snippet,status&id=' + encodeURIComponent(id)).catch(() => ({}))])
    const x = b.items?.[0], y = v.items?.[0]
    if (!x) throw new Error('Nie widzę tej transmisji na kanale.')
    const cd = x.contentDetails || {}
    return { ...mapBroadcast(x), kids: !!x.status?.selfDeclaredMadeForKids, dvr: cd.enableDvr !== false, embed: cd.enableEmbed !== false, latency: cd.latencyPreference || 'normal', category: y?.snippet?.categoryId || '', tags: y?.snippet?.tags || [] }
  }
  async function lastBroadcast() {
    const done = (await call('GET', '/liveBroadcasts?part=id,snippet,status,contentDetails&broadcastType=all&maxResults=50&broadcastStatus=completed')).items || []
    const at = b => b.snippet?.actualStartTime || b.snippet?.scheduledStartTime || ''
    const last = done.sort((a, b) => at(b).localeCompare(at(a)))[0]
    return last ? details(last.id) : { none: true }
  }
  // Transmisja z YouTube Studio bywa podpięta pod inny klucz — przed nadawaniem przepinamy ją na stały klucz aplikacji.
  async function bindToKey(id) {
    const s = await streamKey()
    return mapBroadcast(await call('POST', `/liveBroadcasts/bind?part=id,snippet,status,contentDetails&id=${id}&streamId=${s.id}`))
  }
  // Ręczne „na żywo” (transmisje bez automatycznego startu): gdy YouTube widzi obraz — przez „test”, jeśli ma podgląd.
  async function goLive(id) {
    const get = async () => mapBroadcast((await call('GET', '/liveBroadcasts?part=id,snippet,status,contentDetails&id=' + id)).items?.[0] || {})
    let b = await get()
    if (b.status === 'live' || b.status === 'liveStarting') return b
    if (b.monitor && !['testing', 'testStarting'].includes(b.status)) {
      await call('POST', `/liveBroadcasts/transition?part=status&broadcastStatus=testing&id=${id}`)
      for (let i = 0; i < 20 && (b = await get()).status !== 'testing'; i++) await new Promise(r => setTimeout(r, TEST_BASE ? 10 : 2000))
    }
    try { return mapBroadcast(await call('POST', `/liveBroadcasts/transition?part=id,snippet,status,contentDetails&broadcastStatus=live&id=${id}`)) }
    catch (e) { if (e?.reason === 'redundantTransition') return get(); throw e }
  }
  // Transmisja zaplanowana w YouTube Studio bywa z automatycznym końcem — wyłączamy go przed nadawaniem. YouTube kasuje
  // pola pominięte w aktualizacji, więc wysyłamy obecne ustawienia (bez tylko-do-odczytu) z tą jedną zmianą.
  async function keepAfterOutage(id) {
    const b = (await call('GET', '/liveBroadcasts?part=id,snippet,contentDetails&id=' + id)).items?.[0]
    if (!b?.contentDetails?.enableAutoStop) return { ok: true }
    // enableLowLatency — stare pole, które YouTube wciąż zwraca, ale razem z latencyPreference odrzuca
    // („invalidLatencyPreferenceOptions”); przy „ultraLow” nie wolno też napisów — wtedy je wyłączamy w wysyłanych polach
    const { boundStreamId, boundStreamLastUpdateTimeMs, enableLowLatency, ...details } = b.contentDetails
    const put = cd => call('PUT', '/liveBroadcasts?part=id,snippet,contentDetails', {
      id, snippet: { title: b.snippet.title, description: b.snippet.description, scheduledStartTime: b.snippet.scheduledStartTime },
      contentDetails: { ...cd, enableAutoStop: false },
    })
    try { await put(details) } catch (e) {
      if (e?.reason !== 'invalidLatencyPreferenceOptions') throw e
      await put({ ...details, latencyPreference: details.latencyPreference === 'ultraLow' ? 'low' : details.latencyPreference, closedCaptionsType: 'closedCaptionsDisabled' })
    }
    return { ok: true }
  }
  // Opis filmu po transmisji (rozdziały). Reszta snippetu bez zmian — YouTube kasuje pola pominięte w aktualizacji.
  async function describe({ id, text }) {
    const v = (await call('GET', '/videos?part=snippet&id=' + encodeURIComponent(id))).items?.[0]
    if (!v) throw new Error('Nie widzę tego filmu na kanale — spróbuj za kilka minut.')
    const { title, categoryId, tags, defaultLanguage, defaultAudioLanguage } = v.snippet
    await call('PUT', '/videos?part=snippet', { id, snippet: { title, categoryId, ...(tags ? { tags } : {}), ...(defaultLanguage ? { defaultLanguage } : {}), ...(defaultAudioLanguage ? { defaultAudioLanguage } : {}), description: String(text).slice(0, 5000) } })
    return { ok: true }
  }
  async function endBroadcast(id) { return mapBroadcast(await call('POST', `/liveBroadcasts/transition?part=id,snippet,status,contentDetails&broadcastStatus=complete&id=${id}`)) }
  // Miniatura transmisji (JPEG 1280×720 z pulpitu, do 2 MB). Kanał musi mieć zweryfikowany telefon — inaczej YouTube odmawia.
  async function setThumbnail({ id, jpeg }) {
    const body = Buffer.from(String(jpeg).replace(/^data:image\/\w+;base64,/, ''), 'base64')
    if (!body.length || body.length > 2e6) throw new Error('Miniatura: zły obraz (pusty albo ponad 2 MB).')
    const url = (TEST_BASE || 'https://www.googleapis.com') + '/upload/youtube/v3/thumbnails/set?videoId=' + encodeURIComponent(id)
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + await accessToken(), 'Content-Type': 'image/jpeg' }, body })
      if (res.status === 401 && attempt === 0) { auth.access = ''; continue }
      const data = await res.json().catch(() => ({}))
      if (res.ok) return { ok: true }
      const reason = data?.error?.errors?.[0]?.reason || ''
      logError('POST thumbnails/set ' + res.status + ' ' + reason + ' ' + (data?.error?.message || ''))
      if (/forbidden|thumbnailsDisabled/i.test(reason) || res.status === 403) throw new Error('Miniatura: YouTube nie pozwala na własne miniatury na tym kanale — w YouTube Studio zweryfikuj kanał numerem telefonu (Ustawienia → Kanał → Dostępność funkcji).')
      throw new Error('Miniatura: ' + explain(res.status, data))
    }
  }
  async function deleteBroadcast(id) { await call('DELETE', '/liveBroadcasts?id=' + id); return { ok: true } }

  // Czat transmisji: to, co przyszło od ostatniego pytania (page). YouTube mówi też, kiedy zapytać znowu (wait, ms);
  // każde pytanie kosztuje 5 jednostek dziennego limitu.
  async function chat({ chatId, page = '' }) {
    const r = await call('GET', '/liveChat/messages?part=id,snippet,authorDetails&maxResults=200&liveChatId=' + encodeURIComponent(chatId) + (page ? '&pageToken=' + encodeURIComponent(page) : ''))
    const items = r.items || []
    return {
      page: r.nextPageToken || page, wait: +r.pollingIntervalMillis || 0, ended: !!r.offlineAt,
      removed: items.map(m => m.snippet?.messageDeletedDetails?.deletedMessageId).filter(Boolean),
      messages: items.filter(m => m.snippet?.displayMessage).map(m => ({ id: m.id, at: m.snippet.publishedAt || '', text: m.snippet.displayMessage,
        author: m.authorDetails?.displayName || 'Widz', owner: !!m.authorDetails?.isChatOwner, mod: !!m.authorDetails?.isChatModerator })),
    }
  }
  // Odpowiedź na czacie jako połączony kanał (50 jednostek limitu na wiadomość). YouTube przyjmuje do 200 znaków.
  async function chatSend({ chatId, text }) {
    const msg = String(text || '').trim().slice(0, 200)
    if (!chatId || !msg) return { error: 'Pusta wiadomość.' }
    const m = await call('POST', '/liveChat/messages?part=snippet,authorDetails', { snippet: { liveChatId: chatId, type: 'textMessageEvent', textMessageDetails: { messageText: msg } } })
    return { message: { id: m.id, at: m.snippet?.publishedAt || new Date().toISOString(), text: m.snippet?.displayMessage || msg, author: m.authorDetails?.displayName || 'Ty', owner: true, mod: false } }
  }
  // Filmy z playlisty (bez prywatnych i usuniętych).
  async function playlistVideos(id) {
    const out = []
    let page = ''
    do {
      const r = await call('GET', '/playlistItems?part=snippet,status&maxResults=50&playlistId=' + encodeURIComponent(id) + (page ? '&pageToken=' + page : ''))
      for (const it of r.items || []) if (it.status?.privacyStatus !== 'private' && it.snippet?.resourceId?.videoId) out.push({ id: it.snippet.resourceId.videoId, title: it.snippet.title || '' })
      page = r.nextPageToken || ''
    } while (page && out.length < 2000)
    return out
  }
  // Filmy kanału: do linków przy podkładzie muzycznym.
  async function channelVideos() {
    const uploads = (await call('GET', '/channels?part=contentDetails&mine=true')).items?.[0]?.contentDetails?.relatedPlaylists?.uploads
    return uploads ? playlistVideos(uploads) : []
  }
  // Playlisty kanału do wyboru w panelu muzyki.
  // wszystkie playlisty kanału (po 50 na stronę, najwyżej 10 stron), alfabetycznie
  async function playlists() {
    const out: { id: string; title: string; count: number }[] = []
    let page = ''
    for (let i = 0; i < 10; i++) {
      const r = await call('GET', '/playlists?part=snippet,contentDetails&mine=true&maxResults=50' + (page ? '&pageToken=' + encodeURIComponent(page) : ''))
      for (const p of r.items || []) out.push({ id: p.id, title: p.snippet?.title || '', count: p.contentDetails?.itemCount || 0 })
      page = r.nextPageToken || ''
      if (!page) break
    }
    return out.sort((a, b) => a.title.localeCompare(b.title, 'pl'))
  }

  // Wszystko dla pulpitu naraz: kanał, klucz ze stanem sygnału, transmisje.
  async function overview() {
    if (!auth?.refresh) return { ...status() }
    if (!auth.channelId) await loadChannel()
    const [stream, list] = await Promise.all([streamKey(), broadcasts()])
    // widzowie teraz (tylko trwające transmisje)
    const live = list.filter(b => b.status === 'live').map(b => b.id)
    if (live.length) {
      try {
        const v = (await call('GET', '/videos?part=liveStreamingDetails&id=' + live.join(','))).items || []
        for (const it of v) { const b = list.find(x => x.id === it.id); if (b) b.viewers = +(it.liveStreamingDetails?.concurrentViewers || 0) }
      } catch { /* bez liczby widzów */ }
    }
    return { ...status(), stream, broadcasts: list }
  }

  return { login, logout, status, streamKey, broadcasts, createBroadcast, updateBroadcast, setThumbnail, describe, endBroadcast, deleteBroadcast, details, lastBroadcast, overview, bindToKey, goLive, keepAfterOutage, chat, chatSend, channelVideos, playlists, playlistVideos }
}
