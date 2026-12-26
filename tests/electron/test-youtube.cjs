// Test YouTube (src/main/youtube.ts) z podstawionym serwerem Google: node tests/electron/test-youtube.cjs
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const calls = []
const streams = [], broadcasts = [], thumbs = [], listed = []
let id = 0, fail = 0
const server = http.createServer(async (req, res) => {
  let body = ''
  for await (const ch of req) body += ch
  const url = new URL(req.url, 'http://x')
  calls.push(req.method + ' ' + url.pathname)
  const send = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
  if (url.pathname === '/token') return send({ access_token: 'acc', refresh_token: 'ref', expires_in: 3600 })
  if (req.headers.authorization !== 'Bearer acc') return send({ error: { message: 'unauth' } }, 401)
  if (url.pathname === '/upload/youtube/v3/thumbnails/set') {
    const vid = url.searchParams.get('videoId')
    if (vid === 'noThumb') return send({ error: { errors: [{ reason: 'forbidden' }], message: 'x' } }, 403)
    thumbs.push({ vid, type: req.headers['content-type'], size: body.length }); return send({ items: [{ default: { url: 'x' } }] })
  }
  const p = url.pathname.replace('/youtube/v3', '')
  if (p === '/channels' && fail > 0) { fail--; return send({ error: { code: 500, message: 'Internal error encountered.', errors: [{ reason: 'backendError' }] } }, 500) }
  if (p === '/channels') return send({ items: [{ id: 'UC1', snippet: { title: 'Kościół Na Skale' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] })
  if (p === '/playlistItems' && req.method === 'POST') { const b = JSON.parse(body); if (b.snippet.playlistId === 'zla') return send({ error: { errors: [{ reason: 'playlistNotFound' }], message: 'nie ma playlisty' } }, 404); listed.push(b.snippet); return send(b) }
  if (p === '/playlistItems' && url.searchParams.get('videoId')) return send({ items: listed.filter(x => x.playlistId === url.searchParams.get('playlistId') && x.resourceId.videoId === url.searchParams.get('videoId')) })
  if (p === '/videos' && req.method === 'GET') { const b = broadcasts.find(x => x.id === url.searchParams.get('id')); return send({ items: b ? [{ id: b.id, snippet: { title: b.snippet.title, description: b.snippet.description, categoryId: '22', ...b.video } }] : [] }) }
  if (p === '/videos' && req.method === 'PUT') { const b = JSON.parse(body), x = broadcasts.find(y => y.id === b.id); x.video = b.snippet; return send(b) }
  if (p === '/playlistItems') {
    const second = url.searchParams.get('pageToken') === 'p2'
    const item = (id, title, privacyStatus = 'public') => ({ snippet: { title, resourceId: { videoId: id } }, status: { privacyStatus } })
    return send(second ? { items: [item('vid22222222', 'Drugi film', 'unlisted')] } : { nextPageToken: 'p2', items: [item('vid11111111', 'Ktoś jeszcze'), item('vid00000000', 'Prywatny', 'private')] })
  }
  if (p === '/liveChat/messages') {
    if (url.searchParams.get('liveChatId') === 'off') return send({ error: { errors: [{ reason: 'liveChatDisabled' }], message: 'x' } }, 403)
    if (url.searchParams.get('liveChatId') === 'gone') return send({ error: { errors: [{ reason: 'quotaExceeded' }], message: 'x' } }, 403)
    if (url.searchParams.get('pageToken') === 't1') return send({ nextPageToken: 't2', pollingIntervalMillis: 6000, offlineAt: '2026-11-01T12:00:00Z', items: [{ id: 'd1', snippet: { type: 'messageDeletedEvent', messageDeletedDetails: { deletedMessageId: 'm1' } } }] })
    return send({ nextPageToken: 't1', pollingIntervalMillis: 4000, items: [
      { id: 'm1', snippet: { type: 'textMessageEvent', displayMessage: 'Pokój!', publishedAt: '2026-11-01T11:00:00Z' }, authorDetails: { displayName: 'Ania', isChatModerator: true } },
      { id: 'm2', snippet: { type: 'textMessageEvent', displayMessage: 'Witamy', publishedAt: '2026-11-01T11:01:00Z' }, authorDetails: { displayName: 'Kanał', isChatOwner: true } },
    ] })
  }
  if (p === '/liveStreams' && req.method === 'GET') {
    const list = url.searchParams.get('id') ? streams.filter(s => s.id === url.searchParams.get('id')) : streams
    return send({ items: list })
  }
  if (p === '/liveStreams' && req.method === 'POST') {
    const b = JSON.parse(body)
    const s = { id: 'S' + ++id, snippet: b.snippet, cdn: { ...b.cdn, ingestionInfo: { ingestionAddress: 'rtmp://a.rtmp.youtube.com/live2', streamName: 'klucz-123' } }, status: { streamStatus: 'inactive', healthStatus: { status: 'noData' } }, contentDetails: b.contentDetails }
    streams.push(s); return send(s)
  }
  if (p === '/liveBroadcasts' && req.method === 'POST') {
    const b = JSON.parse(body)
    if (b.status.privacyStatus === 'zly') return send({ error: { errors: [{ reason: 'liveStreamingNotEnabled' }], message: 'x' } }, 403)
    const x = { id: 'B' + ++id, snippet: b.snippet, status: { ...b.status, lifeCycleStatus: 'created' }, contentDetails: b.contentDetails }
    broadcasts.push(x); return send(x)
  }
  if (p === '/liveBroadcasts/bind') { const x = broadcasts.find(b => b.id === url.searchParams.get('id')); x.contentDetails.boundStreamId = url.searchParams.get('streamId'); x.status.lifeCycleStatus = 'ready'; return send(x) }
  if (p === '/liveBroadcasts' && req.method === 'GET') {
    // jak YouTube: broadcastStatus=upcoming|active filtruje, inaczej (mine=true) wszystkie, najstarsze pierwsze, do maxResults
    const st = url.searchParams.get('broadcastStatus'), max = +(url.searchParams.get('maxResults') || 5)
    const of = { upcoming: ['created', 'ready', 'testStarting', 'testing'], active: ['liveStarting', 'live'], completed: ['complete'] }[st]
    const one = url.searchParams.get('id')
    return send({ items: broadcasts.filter(b => (one ? b.id === one : !of || of.includes(b.status.lifeCycleStatus))).slice(0, max) })
  }
  if (p === '/liveBroadcasts' && req.method === 'PUT') { const b = JSON.parse(body);
    // jak prawdziwy YouTube: stare enableLowLatency razem z latencyPreference albo „ultraLow” z napisami → 400
    const cd = b.contentDetails || {}
    if (('enableLowLatency' in cd && cd.latencyPreference) || (cd.latencyPreference === 'ultraLow' && cd.closedCaptionsType && cd.closedCaptionsType !== 'closedCaptionsDisabled')) return send({ error: { message: 'Latency preference not supported with other options selected', errors: [{ reason: 'invalidLatencyPreferenceOptions' }] } }, 400)
    const x = broadcasts.find(y => y.id === b.id); Object.assign(x.snippet, b.snippet); if (b.status) Object.assign(x.status, b.status); if (b.contentDetails) x.contentDetails = b.contentDetails; return send(x) }
  if (p === '/liveBroadcasts/transition') { const x = broadcasts.find(b => b.id === url.searchParams.get('id')); x.status.lifeCycleStatus = 'complete'; return send(x) }
  send({ error: { message: 'nie ma ' + p } }, 404)
})

server.listen(0, '127.0.0.1', async () => {
  try {
    process.env.KNS_YT_BASE = 'http://127.0.0.1:' + server.address().port
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-'))
    const createYouTube = require('../../dist-electron/main/youtube.js').default
    const yt = createYouTube({ dir: () => dir, open: () => {} })
    assert.deepEqual(yt.status(), { loggedIn: false, channel: '', channelId: '' })
    await assert.rejects(yt.broadcasts(), /Połącz aplikację z kanałem YouTube/)
    fail = 2 // błąd po stronie Google dwa razy — trzecia próba się udaje
    assert.equal((await yt.login()).channel, 'Kościół Na Skale')
    assert.match(fs.readFileSync(path.join(dir, 'youtube-bledy.txt'), 'utf8'), /channels 500 Internal error encountered/)

    // stały klucz: tworzony raz, potem ten sam
    const k1 = await yt.streamKey(), k2 = await yt.streamKey()
    assert.equal(k1.key, 'klucz-123'); assert.equal(k1.id, k2.id); assert.equal(streams.length, 1)
    assert.equal(streams[0].contentDetails.isReusable, true)
    // po ponownym uruchomieniu (nowy obiekt) — z zapisanego pliku, bez logowania
    const yt2 = createYouTube({ dir: () => dir, open: () => {} })
    assert.equal(yt2.status().channel, 'Kościół Na Skale')

    // czat: wiadomości, strony, usunięcia, błędy po ludzku
    const c1 = await yt2.chat({ chatId: 'c1' })
    assert.deepEqual([c1.page, c1.wait, c1.ended, c1.messages.length], ['t1', 4000, false, 2])
    assert.deepEqual([c1.messages[0].author, c1.messages[0].mod, c1.messages[1].owner], ['Ania', true, true])
    const c2 = await yt2.chat({ chatId: 'c1', page: c1.page })
    assert.deepEqual([c2.page, c2.ended, c2.removed, c2.messages], ['t2', true, ['m1'], []])
    await assert.rejects(yt2.chat({ chatId: 'off' }), /czat: Czat jest wyłączony/)
    await assert.rejects(yt2.chat({ chatId: 'gone' }), /limit/)
    // filmy kanału: wszystkie strony, bez prywatnych
    assert.deepEqual((await yt2.channelVideos()).map(v => v.id), ['vid11111111', 'vid22222222'])

    const b = await yt2.createBroadcast({ title: 'Nabożeństwo 25.10.2026 — Rodzina dla Pana', description: 'Pieśni: …', start: '2026-10-25T10:12:00.000Z', privacy: 'unlisted' })
    assert.equal(b.streamId, k1.id); assert.equal(b.status, 'ready'); assert.equal(b.url, 'https://youtu.be/' + b.id)
    assert.equal(broadcasts[0].contentDetails.enableAutoStart, true)
    assert.equal(broadcasts[0].contentDetails.enableAutoStop, false) // przerwa w internecie nie może zamknąć transmisji
    const ov = await yt2.overview()
    assert.equal(ov.broadcasts.length, 1); assert.equal(ov.stream.key, 'klucz-123')
    assert.equal((await yt2.updateBroadcast({ ...b, title: 'Nowy tytuł' })).title, 'Nowy tytuł')
    // miniatura z pulpitu (JPEG jako data URL)
    const jpeg = 'data:image/jpeg;base64,' + Buffer.from('ÿØ test miniatury').toString('base64')
    assert.deepEqual(await yt2.setThumbnail({ id: b.id, jpeg }), { ok: true })
    assert.deepEqual(thumbs.at(-1), { vid: b.id, type: 'image/jpeg', size: thumbs.at(-1).size }); assert.ok(thumbs.at(-1).size > 5)
    await assert.rejects(yt2.setThumbnail({ id: 'noThumb', jpeg }), /zweryfikuj kanał/)
    await assert.rejects(yt2.setThumbnail({ id: b.id, jpeg: '' }), /zły obraz/)
    assert.equal((await yt2.endBroadcast(b.id)).status, 'complete')
    assert.equal((await yt2.broadcasts()).length, 0) // zakończone znikają z listy
    // dużo zakończonych na kanale + zaplanowane w YouTube Studio: wszystkie zaplanowane na liście, najbliższa pierwsza
    for (let i = 0; i < 30; i++) broadcasts.push({ id: 'old' + i, snippet: { title: 'Stara ' + i, scheduledStartTime: '2026-01-01T10:00:00Z' }, status: { lifeCycleStatus: 'complete' }, contentDetails: {} })
    broadcasts.push({ id: 'P2', snippet: { title: 'Wieczór uwielbienia', scheduledStartTime: '2026-11-05T17:00:00Z' }, status: { lifeCycleStatus: 'created', privacyStatus: 'public' }, contentDetails: { boundStreamId: 'inny' } })
    broadcasts.push({ id: 'P1', snippet: { title: 'Nabożeństwo 1.11', scheduledStartTime: '2026-11-01T09:00:00Z' }, status: { lifeCycleStatus: 'ready', privacyStatus: 'public' }, contentDetails: {} })
    assert.deepEqual((await yt2.broadcasts()).map(x => x.id), ['P1', 'P2'])
    // zaplanowana w YouTube Studio z automatycznym końcem: wyłączony, reszta ustawień bez zmian, pola tylko do odczytu nie idą
    broadcasts.push({ id: 'P3', snippet: { title: 'Z auto-stopem', description: 'Opis', scheduledStartTime: '2026-11-08T09:00:00Z' }, status: { lifeCycleStatus: 'ready', privacyStatus: 'public' }, contentDetails: { boundStreamId: 'S1', enableAutoStop: true, enableDvr: false, monitorStream: { enableMonitorStream: true, broadcastStreamDelayMs: 5000 } } })
    assert.equal((await yt2.broadcasts()).find(x => x.id === 'P3').autoStop, true)
    await yt2.keepAfterOutage('P3')
    assert.deepEqual(broadcasts.at(-1).contentDetails, { enableAutoStop: false, enableDvr: false, monitorStream: { enableMonitorStream: true, broadcastStreamDelayMs: 5000 } })
    assert.equal(broadcasts.at(-1).snippet.description, 'Opis')
    // z YouTube Studio: stare enableLowLatency obok latencyPreference (błąd 400 z 26 i 28.11) — wysyłamy bez niego
    broadcasts.push({ id: 'P4', snippet: { title: 'Studio', scheduledStartTime: '2026-11-29T09:00:00Z' }, status: { lifeCycleStatus: 'ready', privacyStatus: 'public' }, contentDetails: { boundStreamId: 'S1', enableAutoStop: true, enableLowLatency: false, latencyPreference: 'normal', closedCaptionsType: 'closedCaptionsDisabled' } })
    await yt2.keepAfterOutage('P4')
    assert.deepEqual(broadcasts.at(-1).contentDetails, { enableAutoStop: false, latencyPreference: 'normal', closedCaptionsType: 'closedCaptionsDisabled' })
    // „ultraLow” z napisami: drugi raz z niskim opóźnieniem i bez napisów
    broadcasts.push({ id: 'P5', snippet: { title: 'Studio 2', scheduledStartTime: '2026-11-29T09:00:00Z' }, status: { lifeCycleStatus: 'ready', privacyStatus: 'public' }, contentDetails: { enableAutoStop: true, latencyPreference: 'ultraLow', closedCaptionsType: 'closedCaptionsHttpPost' } })
    await yt2.keepAfterOutage('P5')
    assert.deepEqual(broadcasts.at(-1).contentDetails, { enableAutoStop: false, latencyPreference: 'low', closedCaptionsType: 'closedCaptionsDisabled' })
    await assert.rejects(yt2.createBroadcast({ title: 'x', start: '2026-10-25T10:00:00Z', privacy: 'zly' }), /nie są włączone transmisje na żywo/)
    // ustawienia jak w YouTube Studio: przy tworzeniu, w edycji i z ostatniej zakończonej
    const full = await yt2.createBroadcast({ title: 'Pełna', description: 'Stały opis', start: '2027-01-03T11:00:00Z', privacy: 'public', kids: false, dvr: false, latency: 'low', embed: false, category: '29', tags: ['kazanie', 'KNS'], playlist: 'PL1' })
    assert.equal(full.warn, undefined)
    const x = broadcasts.find(b => b.id === full.id)
    assert.deepEqual([x.contentDetails.enableDvr, x.contentDetails.enableEmbed, x.contentDetails.latencyPreference, x.contentDetails.enableAutoStop], [false, false, 'low', false])
    assert.deepEqual([x.video.categoryId, x.video.tags, x.video.description], ['29', ['kazanie', 'KNS'], 'Stały opis'])
    assert.equal(listed.length, 1)
    const det = await yt2.details(full.id)
    assert.deepEqual([det.dvr, det.embed, det.latency, det.category, det.tags, det.privacy], [false, false, 'low', '29', ['kazanie', 'KNS'], 'public'])
    await yt2.updateBroadcast({ id: full.id, title: 'Po zmianie', description: 'Inny', start: '2027-01-03T12:00:00Z', privacy: 'unlisted', dvr: true, playlist: 'PL1' })
    assert.deepEqual([x.snippet.title, x.status.privacyStatus, x.status.selfDeclaredMadeForKids, x.contentDetails.enableDvr, x.contentDetails.latencyPreference, listed.length], ['Po zmianie', 'unlisted', false, true, 'low', 1])
    // zła playlista nie psuje transmisji
    assert.match((await yt2.createBroadcast({ title: 'y', start: '2027-01-10T11:00:00Z', playlist: 'zla' })).warn, /jest na YouTube, ale nie ustawiły się: playlista/)
    broadcasts.push({ id: 'Z9', snippet: { title: 'Ostatnia', description: 'Opis ostatniej', scheduledStartTime: '2026-12-20T11:00:00Z', actualStartTime: '2026-12-20T11:00:00Z' }, status: { lifeCycleStatus: 'complete', privacyStatus: 'public' }, contentDetails: { enableDvr: true } })
    const last = await yt2.lastBroadcast()
    assert.deepEqual([last.id, last.description], ['Z9', 'Opis ostatniej'])
    yt2.logout()
    assert.equal(yt2.status().loggedIn, false)
    console.log('youtube: wszystkie testy OK')
    server.closeAllConnections(); server.close()
  } catch (e) { console.error(e); process.exit(1) }
})
