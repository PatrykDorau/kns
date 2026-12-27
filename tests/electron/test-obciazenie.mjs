// Próba obciążenia: transmisja na lokalny serwer (koder jak u widzów), kolejno wszystkie sceny i nakładki; mierzy klatki, czas rysowania,
// procesor, kartę i pamięć, a potem sprawdza to, co naprawdę wyszło. Bez prawdziwych usług. Po npm run build i build:native:
// node tests/electron/test-obciazenie.mjs [klatki=30] [okrążenia=1] [folder na wyniki]
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { app, wait } from './aplikacja.mjs'

const FPS = +process.argv[2] || 30, LAPS = +process.argv[3] || 1, dir = process.argv[4] || fs.mkdtempSync(path.join(os.tmpdir(), 'kns-obc-'))
const base = 19600 + (FPS === 60 ? 10 : 0), RTMP = base, YT = base + 1, HOLD = 3500, encoder = process.env.KNS_E2E_ENCODER || 'native'
fs.mkdirSync(dir, { recursive: true })
const ffmpeg = path.resolve('node_modules/ffmpeg-static/ffmpeg.exe'), flv = path.join(dir, `nadane-${FPS}.flv`), results = []
const ok = (name, cond, extra = '') => { results.push(!!cond); console.log((cond ? 'OK   ' : 'BŁĄD ') + name + (extra ? ' — ' + extra : '')) }
const slash = p => p.split(path.sep).join('/')

let up = false, bc = null
const stream = { id: 'S1', snippet: { title: 'KNS Nabo — stały klucz' }, cdn: { ingestionInfo: { ingestionAddress: `rtmp://127.0.0.1:${RTMP}/live2`, streamName: 'k' } }, status: { streamStatus: 'inactive', healthStatus: { status: 'good' } }, contentDetails: { isReusable: true } }
const yt = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c
  const url = new URL(req.url, 'http://x'), p = url.pathname.replace('/youtube/v3', ''), send = d => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(d))
  if (p === '/token') return send({ access_token: 'a', refresh_token: 'r', expires_in: 3600 })
  if (p === '/channels') return send({ items: [{ id: 'UC1', snippet: { title: 'Kanał testowy' } }] })
  if (p === '/liveStreams') { stream.status.streamStatus = up ? 'active' : 'inactive'; if (up && bc?.status.lifeCycleStatus === 'ready') bc.status.lifeCycleStatus = 'live'; return send({ items: [stream] }) }
  if (p === '/liveBroadcasts' && req.method === 'POST') { const b = JSON.parse(body); bc = { id: 'B1', snippet: b.snippet, status: { ...b.status, lifeCycleStatus: 'created' }, contentDetails: b.contentDetails }; return send(bc) }
  if (p === '/liveBroadcasts/bind') { bc.contentDetails.boundStreamId = 'S1'; bc.status.lifeCycleStatus = 'ready'; return send(bc) }
  if (p === '/liveBroadcasts/transition') { bc.status.lifeCycleStatus = url.searchParams.get('broadcastStatus'); return send(bc) }
  if (p === '/liveBroadcasts') { const of = { upcoming: ['created', 'ready'], active: ['live'] }[url.searchParams.get('broadcastStatus')]; return send({ items: bc && (!of || of.includes(bc.status.lifeCycleStatus)) ? [bc] : [] }) }
  send({ items: [] })
})
await new Promise(r => yt.listen(YT, '127.0.0.1', r))
const film = path.join(dir, 'film.mp4'), foto = path.join(dir, 'foto.png')
spawnSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=8', '-f', 'lavfi', '-i', 'sine=440:d=8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film])
spawnSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=s=4000x2250', '-frames:v', '1', foto])
const sink = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-listen', '1', '-i', `rtmp://127.0.0.1:${RTMP}/live2/k`, '-c', 'copy', '-y', flv], { windowsHide: true, stdio: 'ignore' })
const a = await app({ profile: path.join(dir, 'profil-' + Date.now()), port: base + 2, env: { KNS_YT_BASE: `http://127.0.0.1:${YT}` }, w: 1600, h: 900 })
const day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), rows = [], marks = []
try {
  await wait(1200)
  await a.ev(`setInterval(()=>{const b=$$('.gr-panel button').find(x=>x.innerText.trim()==='Później'); if(b)b.click()},150);
    s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); Object.assign(s.settings,{streamEngine:'studio',ovlMore:true,deskLayout:'cols',streamFps:${FPS},streamQuality:'1080',streamKbps:0,streamEncoder:'${encoder}',ytPrivacy:'private',streamLyrics:'off'}); s.role.value='stream'; await w(2500);
    s.items.value.push({id:'o-film',lib:'stream',type:'video',path:${JSON.stringify(slash(film))},name:'Film'},{id:'o-foto',lib:'stream',type:'image',path:${JSON.stringify(slash(foto))},name:'Zdjęcie'});
    s.services.value=[{id:'t1',date:'${day}',time:'10:00',speaker:'Jan Przykładowy',sermonTitle:'Dom zbudowany na skale',passage:'Mt 7,24-27',songs:[],program:[]}]; window.__api=window[Object.keys(window).find(k=>typeof window[k]?.sysUsage==='function')];
    const mic=(await navigator.mediaDevices.enumerateDevices()).find(d=>d.kind==='audioinput'&&!/default|communications/.test(d.deviceId)); await u.setAudio(mic.deviceId);
    s.settings.railFolded=false; await w(500); await clk('Połącz z YouTube'); await w(1200); return 1`)
  const probe = `const y=await __api.sysUsage().catch(()=>({})), f=u.frames; return {t:Date.now(),fps:st.outFps,paint:st.paintMs,lat:st.encLat,sent:f.sent,due:f.due,dup:f.dup,gap:f.gap,skip:st.skipped,late:st.late,cpu:y.cpu,app:y.appCpu,gpu:y.gpu,enc:y.gpuEnc,mem:y.appMem,err:st.error}`
  const mem0 = await a.ev(probe)
  // test kodera (Ustawienia → „Sprawdź”) w toku: start transmisji ma go przerwać — dawniej jego koniec wyłączał koder transmisji
  await a.ev(`window.__bench=u.benchEncoder(u.studioCanvas(),'1080',${FPS},8000,'${encoder}'); await w(1500); await clk('Rozpocznij','.desk-golive'); await w(500); await clk('Rozpocznij teraz','.gl-go'); await w(500); const b=$$('.ask-btns button').pop(); if(b)b.click(); return 1`)
  ok('transmisja ruszyła', await a.until(`return /NA ŻYWO/.test(document.querySelector('.desk-onair')?.innerText||'')`, 25000), await a.ev(`return 'koder: '+(st.encoder||s.settings.streamEncoder)+' '+(st.error||'')`)); up = true
  ok('test kodera przerwany przez start', await a.ev(`return (await __bench).stopped===true`))
  await wait(4000)
  const t0 = Date.now(), first = await a.ev(probe)
  const steps = [
    ...['camera', 'projector', 'countdown', 'media', 'life', 'end', 'split', 'duo', 'reply', 'supper', 'title', 'break'].map(id => [id, id === 'media' ? `st.preview.media='o-film'; u.setScene('media');` : id === 'projector' ? `st.projector={kind:'image',url:'media://local/'+encodeURIComponent(${JSON.stringify(slash(foto))})}; u.setScene('projector');` : `u.setScene('${id}');`]),
    ['media + zdjęcie 4000 px', `st.preview.media='o-foto'; u.setScene('media');`],
    ['kamera + napisy', `u.setScene('camera'); st.preview.lyricsOn=st.program.lyricsOn=true; st.lyrics='Pierwsza linia testowego napisu\\nDruga linia testowego napisu';`],
    ['kamera + werset', `st.lyrics=''; st.preview.verse={text:'Przykładowy tekst wersetu do próby obciążenia, dość długi, żeby zajął kilka wierszy na obrazie.',ref:'Test 1,1',tr:''};`],
    ['kamera + pasek, baner, QR, modlitwa, okienko', `st.preview.verse=null; st.preview.lowerThird=true; st.preview.endOvl=true; st.preview.prayer=true; st.preview.qr=true; st.preview.pips=[{id:'p1',src:'o-film',corner:'tr',size:'medium'}];`],
    ['tylko kamera', `Object.assign(st.preview,{lowerThird:false,endOvl:false,prayer:false,qr:false,pips:[]});`],
  ]
  for (let lap = 0; lap < LAPS; lap++) for (const [name, go] of steps) {
    const before = await a.ev(probe)
    await a.ev(`${go} await w(250); u.take(); return 1`)
    marks.push([name, (Date.now() - t0) / 1000 + 2])
    const own = []
    for (let i = 0; i < Math.round(HOLD / 700); i++) { await wait(640); own.push(await a.ev(probe)) }
    const z = own.at(-1), max = k => Math.max(...own.map(x => +x[k] || 0))
    rows.push({ lap, name, dup: z.dup - before.dup, gap: z.gap - before.gap, skip: z.skip - before.skip, late: z.late - before.late, paint: max('paint'), lat: max('lat'), cpu: max('cpu'), app: max('app'), gpu: max('gpu'), enc: max('enc'), mem: z.mem, scene: await a.ev(`return st.program.scene`), err: z.err })
    if (lap === 0 && /countdown|okienko|life/.test(name)) await a.shot(path.join(dir, `pulpit-${FPS}-${rows.length}.png`))
  }
  const end = await a.ev(probe), sec = (Date.now() - t0) / 1000
  if (LAPS < 4) for (const r of rows) console.log(`     ${r.name.padEnd(46)} powtórzone ${r.dup}  zgubione ${r.gap + r.skip}  rysowanie ${r.paint.toFixed?.(1)} ms  CPU ${r.cpu}% (my ${r.app}%)  GPU ${r.gpu}%  ${r.mem} MB`)
  const lost = rows.reduce((n, r) => n + r.gap + r.skip, 0), dup = rows.reduce((n, r) => n + r.dup, 0), all = rows.length * HOLD / 1000 * FPS
  ok('każda scena naprawdę weszła na wizję', rows.every(r => r.scene), [...new Set(rows.map(r => r.scene))].length + ' scen')
  const rate = (end.sent - first.sent) / ((end.t - first.t) / 1000) // liczniki kodera przychodzą co sekundę — tempo tylko z całości
  ok('płynność: tempo z całej próby', Math.abs(rate - FPS) < FPS * 0.02, rate.toFixed(2) + ' z ' + FPS + ' kl./s')
  ok('żadna scena nie gubi klatek', rows.every(r => r.gap + r.skip === 0 && r.dup <= 2), rows.filter(r => r.gap + r.skip + r.dup).map(r => `${r.name}: ${r.gap + r.skip}/${r.dup}`).join(', '))
  ok('zgubione klatki ≤ 0,1%, powtórzone ≤ 1%', lost <= all * 0.001 && dup <= all * 0.01, `zgubione ${lost}, powtórzone ${dup} z ok. ${Math.round(all)}`)
  const mems = rows.map(r => r.mem).filter(Boolean), q = Math.max(1, mems.length >> 2), avg = l => l.reduce((x, y) => x + y, 0) / l.length
  console.log(`     pamięć: przed ${mem0.mem} MB, na początku ${Math.round(avg(mems.slice(0, q)))}, na końcu ${Math.round(avg(mems.slice(-q)))}, najwięcej ${Math.max(...mems)} MB; CPU razem do ${Math.max(...rows.map(r => r.cpu))}%, aplikacja do ${Math.max(...rows.map(r => r.app))}%, GPU do ${Math.max(...rows.map(r => r.gpu))}%, koder karty do ${Math.max(...rows.map(r => r.enc))}%; ${Math.round(sec)} s`)
  if (LAPS >= 3) { const lapMem = Array.from({ length: LAPS }, (_, i) => Math.round(avg(rows.filter(r => r.lap === i).map(r => r.mem)))); ok('pamięć nie rośnie z każdym okrążeniem', lapMem.at(-1) - lapMem[1] < 150, lapMem.join(' → ') + ' MB') }
  await a.ev(`await clk('Zakończ transmisję','.desk-stop'); await w(300); const b=$$('.ask-btns button').pop(); if(b)b.click(); return 1`)
  ok('koniec w aplikacji i na YouTube', await a.until(`return !document.querySelector('.desk-onair')`, 10000) && await (async () => { for (let i = 0; i < 10 && bc.status.lifeCycleStatus !== 'complete'; i++) await wait(400); return bc.status.lifeCycleStatus === 'complete' })())
  ok('brak błędów w konsoli', !a.errors.length, [...new Set(a.errors)].slice(0, 3).join(' || '))
} catch (e) { ok('przebieg próby', false, e.message); await a.shot(path.join(dir, 'blad.png')).catch(() => {}) }
await a.close(); yt.close()
await wait(800); sink.kill()

/* ---------- to, co wyszło do YouTube ---------- */
if (fs.existsSync(flv)) {
  const crc = m => spawnSync(ffmpeg, ['-loglevel', 'error', '-i', flv, '-map', m, '-c', 'copy', '-f', 'framecrc', '-'], { encoding: 'utf8', maxBuffer: 1e9 }).stdout.split('\n').filter(l => l && l[0] !== '#').map(l => l.split(',').map(Number))
  const v = crc('0:v'), au = crc('0:a'), pts = v.map(x => x[2]).sort((x, y) => x - y), gaps = pts.slice(1).map((x, i) => x - pts[i]), dur = (pts.at(-1) - pts[0]) / 1000
  ok('nagranie z serwera: równe odstępy klatek', gaps.every(x => x >= 0) && Math.max(...gaps) <= 2500 / FPS, `${v.length} klatek, ${dur.toFixed(1)} s, największa przerwa ${Math.max(...gaps)} ms, przepływność ${(v.reduce((n, x) => n + x[4], 0) * 8 / dur / 1e6).toFixed(1)} Mb/s`)
  ok('dźwięk tak długi jak obraz', Math.abs((au.at(-1)[1] - au[0][1]) / 1000 - dur) < 1.5, ((au.at(-1)[1] - au[0][1]) / 1000).toFixed(1) + ' s')
  const log = spawnSync(ffmpeg, ['-hide_banner', '-i', flv, '-vf', 'scale=320:-1,blackdetect=d=0.2:pix_th=0.05', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1e8 }).stderr
  const black = [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(m => m[1] + '–' + m[2])
  ok('odkodowuje się bez błędów i bez czarnych dziur', !/error|corrupt|invalid/i.test(log.replace(/Error-resilien\w*/g, '')) && !black.length, black.join(', '))
  ok('dźwięk nie jest ciszą', +(/max_volume: (-?[\d.]+)/.exec(log)?.[1] ?? -99) > -40, /max_volume: .*/.exec(log)?.[0])
  if (LAPS === 1) {
    const total = marks.map(m => m[1] + 3.2) // środek każdej sceny (transmisja ruszyła ~4 s przed pierwszą)
    spawnSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', flv, '-vf', `select='${total.map(t => `eq(n,${Math.round(t * FPS)})`).join('+')}',scale=480:-1,tile=4x5:padding=6`, '-frames:v', '1', path.join(dir, `arkusz-${FPS}.png`)])
  }
}
fs.writeFileSync(path.join(dir, `wyniki-${FPS}.json`), JSON.stringify({ rows, marks }, null, 1))
console.log(`\n${results.filter(Boolean).length}/${results.length} OK   ${dir}`)
process.exit(results.every(Boolean) ? 0 : 1)
