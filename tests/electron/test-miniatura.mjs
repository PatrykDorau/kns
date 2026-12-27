// Miniatura transmisji: układy, kolory, własny napis i obraz, wysyłka na (podstawiony) YouTube, powrót do planu za tydzień.
// Ukryta aplikacja, bez prawdziwych usług. Po npm run build: node tests/electron/test-miniatura.mjs [folder na zrzuty]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const project = process.cwd(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-mini-')), profile = path.join(tmp, 'profil')
const shots = process.argv[2] || path.join(tmp, 'zrzuty'); fs.mkdirSync(shots, { recursive: true })
const wait = ms => new Promise(r => setTimeout(r, ms)), YT = 19493, results = []
const ok = (name, cond, extra = '') => { results.push(!!cond); console.log((cond ? 'OK   ' : 'BŁĄD ') + name + (extra ? ' — ' + extra : '')) }

/* podstawiony YouTube: jedna zaplanowana transmisja, zapamiętuje przysłane miniatury */
const sent = [], day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), next = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10)
const stream = { id: 'S1', snippet: { title: 'KNS Nabo — stały klucz' }, cdn: { ingestionInfo: { ingestionAddress: 'rtmp://127.0.0.1:9/x', streamName: 'k' } }, status: { streamStatus: 'inactive', healthStatus: { status: 'noData' } } }
const bc = { id: 'B1', snippet: { title: 'Zaplanowana testowa', scheduledStartTime: day + 'T09:00:00Z' }, status: { lifeCycleStatus: 'ready', privacyStatus: 'private' }, contentDetails: { boundStreamId: 'S1', enableAutoStart: true } }
let refuse = false
const yt = http.createServer(async (req, res) => {
  const parts = []; for await (const c of req) parts.push(c)
  const url = new URL(req.url, 'http://x'), send = (d, s = 200) => res.writeHead(s, { 'Content-Type': 'application/json' }).end(JSON.stringify(d))
  if (url.pathname === '/token') return send({ access_token: 'a', refresh_token: 'r', expires_in: 3600 })
  if (url.pathname.endsWith('/thumbnails/set')) { if (refuse) return send({ error: { errors: [{ reason: 'forbidden' }] } }, 403); sent.push({ id: url.searchParams.get('videoId'), body: Buffer.concat(parts) }); return send({}) }
  const p = url.pathname.replace('/youtube/v3', '')
  if (p === '/channels') return send({ items: [{ id: 'UC1', snippet: { title: 'Kanał testowy' } }] })
  if (p === '/liveStreams') return send({ items: [stream] })
  if (p === '/liveBroadcasts') return send({ items: url.searchParams.get('broadcastStatus') === 'upcoming' ? [bc] : [] })
  send({ items: [] })
})
await new Promise(r => yt.listen(YT, '127.0.0.1', r))

const env = { ...process.env, RZUTNIK_HIDDEN: '1', KNS_CUE_BASE: 'http://127.0.0.1:9', KNS_YT_BASE: `http://127.0.0.1:${YT}` }
delete env.ELECTRON_RUN_AS_NODE
const proc = spawn(path.join(project, 'node_modules/electron/dist/electron.exe'), ['.', '--user-data-dir=' + profile, '--remote-debugging-port=9434', '--use-fake-device-for-media-stream', '--disable-features=MediaFoundationD3D11VideoCapture', '--use-fake-ui-for-media-stream'], { cwd: project, env, stdio: 'ignore' })
let target
for (let i = 0; i < 40 && !target; i++) { await wait(500); try { target = (await (await fetch('http://127.0.0.1:9434/json')).json()).find(t => t.type === 'page' && !/output|stage/i.test(t.url)) } catch { /* startuje */ } }
if (!target) { proc.kill(); throw new Error('Brak okna') }
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r))
let n = 0
const pending = new Map(), errors = []
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300)) })
const send = (method, params = {}) => new Promise(r => { const i = ++n; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const HELP = `const w=ms=>new Promise(r=>setTimeout(r,ms)), $$=s=>[...document.querySelectorAll(s)], s=window.rzutnik, u=window.rzutnikStream;
const byText=(t,q='button')=>$$(q).find(b=>b.innerText.trim()===t)||$$(q).find(b=>b.innerText.includes(t));
const clk=async(t,q)=>{const b=byText(t,q); if(!b) throw new Error('nie ma przycisku: '+t); b.click(); await w(300)};
const bmp=async d=>{const i=new Image(); i.src=d; await i.decode(); const c=document.createElement('canvas'); c.width=i.naturalWidth; c.height=i.naturalHeight; const p=c.getContext('2d'); p.drawImage(i,0,0); return {w:c.width,h:c.height,px:(x,y)=>[...p.getImageData(x,y,1,1).data].slice(0,3),all:p.getImageData(0,0,c.width,c.height).data}};`
const ev = async x => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${HELP}${x}})()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'błąd'); return r.result?.result?.value }
const until = async (x, ms = 15000) => { const e = Date.now() + ms; for (;;) { if (await ev(x)) return true; if (Date.now() > e) return false; await wait(250) } }
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, name), Buffer.from(r.result.data, 'base64')) }
const save = (name, d) => fs.writeFileSync(path.join(shots, name), Buffer.from(d.split(',')[1], 'base64'))
await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
const LAYOUTS = ['fragment', 'srodek'], COLORS = ['krem', 'bialy', 'pomarancz', 'granat', 'zielen', 'czern']

try {
  await wait(1500)
  const file = path.join(tmp, 'osoba.png').split(path.sep).join('/'), red = path.join(tmp, 'wlasny.png').split(path.sep).join('/')
  await ev(`s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.streamEngine='studio'; s.settings.railFolded=false; s.settings.deskLayout='cols'; s.role.value='stream'; await w(2500); return 1`)
  const pic = await ev(`const c=document.createElement('canvas'); c.width=600; c.height=800; const p=c.getContext('2d'); p.fillStyle='#3a5a8a'; p.beginPath(); p.arc(300,230,140,0,7); p.fill(); p.fillRect(80,420,440,380); return c.toDataURL()`)
  const own = await ev(`const c=document.createElement('canvas'); c.width=1000; c.height=1000; const p=c.getContext('2d'); p.fillStyle='#ff0000'; p.fillRect(0,0,1000,1000); return c.toDataURL()`)
  fs.writeFileSync(file, Buffer.from(pic.split(',')[1], 'base64')); fs.writeFileSync(red, Buffer.from(own.split(',')[1], 'base64'))
  await ev(`s.items.value.push({id:'t-os',lib:'stream',type:'image',path:${JSON.stringify(file)},title:'Osoba'},{id:'t-wl',lib:'stream',type:'image',path:${JSON.stringify(red)},name:'Własny obraz',title:'Własny obraz'}); s.settings.cardPhotos=[{name:'Jan Przykładowy',pic:'t-os'}];
    s.services.value=[{id:'t1',date:'${day}',time:'10:00',speaker:'Jan Przykładowy',sermonTitle:'Dom zbudowany na skale',passage:'Mt 7,24-27',songs:[],program:[]},{id:'t2',date:'${next}',time:'10:00',speaker:'Anna Testowa',sermonTitle:'Inny tytuł',passage:'J 3,16',songs:[],program:[]}]; await w(600); return 1`)

  /* ---------- rysowanie ---------- */
  const look = (layout, color = 'krem', more = '') => `{layout:'${layout}',color:'${color}',passage:true,speaker:true,date:true,brand:true${more}}`
  for (const l of LAYOUTS) save(`uklad-${l}.jpg`, await ev(`return u.sermonThumb(s.services.value[0],${look(l, { fragment: 'zielen' }[l] || 'krem')})`))
  ok('każdy układ w każdym kolorze: 1280×720, do 2 MB, coś narysowane', await ev(`const bad=[]; for(const l of ${JSON.stringify(LAYOUTS)}) for(const c of ${JSON.stringify(COLORS)}){const d=await u.sermonThumb(s.services.value[0],{...${look('srodek')},layout:l,color:c}); const b=await bmp(d); const v=new Set(); for(let i=0;i<b.all.length;i+=4004)v.add(b.all[i]>>4); if(b.w!==1280||b.h!==720||d.length*0.75>2e6||v.size<4)bad.push(l+'/'+c)} return bad.join(', ')||true`) === true)
  ok('układy różnią się od siebie', await ev(`const a=new Set(); for(const l of ${JSON.stringify(LAYOUTS)}) a.add(await u.sermonThumb(s.services.value[0],{...${look('srodek')},layout:l})); return a.size===2`))
  // róg z czasem trwania na YouTube (ok. 14% szerokości, 9% wysokości) — bez napisów, także przy bardzo długich danych
  const long = `{...s.services.value[0],sermonTitle:'Jak żyć w niespokojnych czasach, kiedy wszystko dookoła się zmienia, a nadzieja przygasa',passage:'1 List do Koryntian 12,12-31 i 13,1-13',speaker:'Aleksandra Konstantynopolitańczykowianeczka'}`
  for (const l of LAYOUTS) save(`dlugi-${l}.jpg`, await ev(`return u.sermonThumb(${long},${look(l, 'granat')})`))
  ok('prawy dolny róg wolny (czas trwania na YouTube)', await ev(`const bad=[]; for(const sv of [s.services.value[0],${long}]) for(const l of ['srodek','fragment']){const b=await bmp(await u.sermonThumb(sv,{...${look('srodek', 'bialy')},layout:l})); for(let y=655;y<718;y+=3)for(let x=1105;x<1278;x+=3) if(b.px(x,y)[0]<200){bad.push(l);y=999;break}} return bad.join(',')||true`) === true)
  ok('puste dane w planie też dają miniaturę', await ev(`for(const l of ${JSON.stringify(LAYOUTS)}) await u.sermonThumb({id:'p',date:'${day}',time:'',speaker:'',sermonTitle:'',passage:''},{...${look('srodek')},layout:l}); return true`))
  save('pusty.jpg', await ev(`return u.sermonThumb({id:'p',date:'${day}',time:'',speaker:'',sermonTitle:'',passage:''},${look('srodek', 'zielen')})`))

  /* ---------- okno wyboru ---------- */
  await ev(`setInterval(()=>{const b=[...document.querySelectorAll('.gr-panel button')].find(x=>x.innerText.trim()==='Później'); if(b)b.click()},100); await w(300); s.settings.railFolded=false; await w(500); await clk('Połącz z YouTube'); await w(1500); return 1`)
  ok('YouTube połączony', await until(`return !!document.querySelector('.ythumb')`))
  await shot('1-pulpit.png')
  await ev(`await clk('Zmień wygląd…','.ythumb button'); return 1`)
  ok('okno: dwa układy z podglądem i własny obraz', await until(`return $$('.th-tile img').length===2&&!!byText('Wgraj z dysku…','.th-tile')&&!!document.querySelector('.th-big img')`))
  await shot('2-okno.png'); await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false }); await wait(300); await shot('2-okno-1366.png')
  ok('okno mieści się na laptopie 1366×768 i prawa kolumna go nie zasłania', await ev(`const m=document.querySelector('.th'); const r=m.getBoundingClientRect(); return m.scrollWidth<=m.clientWidth+1&&r.right<=innerWidth&&!!document.elementFromPoint(r.right-30,r.y+30)?.closest('.th')`))
  await ev(`await clk('Tytuł','.th-tile'); document.querySelector('[aria-label="Kolor: Granat"]').click(); await w(900); return 1`)
  ok('układ i kolor zapisane', await ev(`const L=s.settings.ytThumbLook; return L.layout==='srodek'&&L.color==='granat'`))
  ok('duży podgląd w wybranym kolorze', await until(`const b=await bmp(document.querySelector('.th-big img').src); const p=b.px(1270,8); return Math.abs(p[0]-0x1d)<8&&Math.abs(p[2]-0x44)<8`))
  await ev(`const i=document.querySelector('.th-field input'); i.value='Własny napis'; i.dispatchEvent(new Event('change')); await w(900); return 1`)
  await shot('3-okno-granat.png')
  await ev(`await clk('Ustaw teraz na YouTube','.th button'); return 1`)
  ok('przed wysłaniem pyta', await ev(`return /zostanie zastąpiona/.test(document.querySelector('.ask-panel')?.innerText||'')`) && !sent.length)
  ok('pytanie widać nad oknem', await ev(`const r=document.querySelector('.ask-panel').getBoundingClientRect(); return !!document.elementFromPoint(r.x+r.width/2,r.y+20)?.closest('.ask-panel')`))
  await ev(`await clk('Ustaw na YouTube','.ask-panel button'); return 1`)
  ok('miniatura na YouTube: JPEG tej transmisji', await until(`return /już na YouTube/.test(document.querySelector('.th-foot').innerText)`) && sent.length === 1 && sent[0].id === 'B1' && sent[0].body[0] === 0xff && sent[0].body[1] === 0xd8, sent[0] ? Math.round(sent[0].body.length / 1000) + ' kB' : 'nic')
  await ev(`document.querySelector('[aria-label="Kolor: Czerń"]').click(); await w(700); return 1`)
  ok('po zmianie wyglądu: jeszcze niewysłana', await ev(`return /niewysłana/i.test(document.querySelector('.th-foot').innerText)`))

  /* ---------- własny obraz ---------- */
  await ev(`await clk('z biblioteki…','.th button'); await w(500); const t=byText('Biblioteka','.pp [role=tab]'); if(t)t.click(); await w(300); return 1`)
  await shot('4-wybor.png')
  ok('wybór zdjęcia otwiera się nad oknem miniatury', await ev(`const r=document.querySelector('.pp-layer .pp').getBoundingClientRect(); return !!document.elementFromPoint(r.x+r.width/2,r.y+30)?.closest('.pp')`))
  await ev(`await w(400); const k=$$('.pp-card').find(b=>decodeURIComponent(b.querySelector('img')?.src||'').includes('wlasny.png')); if(!k) throw new Error('brak obrazu w wyborze'); k.click(); await w(1200); return 1`)
  ok('własny obraz bez zmian, przycięty do 16:9', await until(`const b=await bmp(document.querySelector('.th-big img').src); return b.w===1280&&[[5,5],[640,360],[1270,710]].every(([x,y])=>{const p=b.px(x,y);return p[0]>240&&p[1]<15})`))
  await shot('4-wlasny-obraz.png')
  refuse = true
  await ev(`await clk('Ustaw teraz na YouTube','.th button'); await clk('Ustaw na YouTube','.ask-panel button'); await w(900); return 1`)
  ok('odmowa YouTube: jasny komunikat w oknie', await ev(`return /zweryfikuj kanał numerem telefonu/.test(document.querySelector('.th').innerText)`)); refuse = false
  ok('za tydzień: bez starego napisu i obrazu, wygląd zostaje', await ev(`const a=s.settings.ytThumbOwn; const b=await bmp(await u.sermonThumb(s.services.value[1])); const p=b.px(1270,8); return a.svc==='t1'&&a.on&&p[0]<30&&p[1]<30`))
  await ev(`await clk('Fragment','.th-tile'); await w(800); return 1`)
  ok('klik w układ wraca od własnego obrazu', await ev(`return !s.settings.ytThumbOwn.on&&s.settings.ytThumbLook.layout==='fragment'`))
  await ev(`await clk('Gotowe','.th button'); return 1`)
  ok('okno zamknięte', await ev(`return !document.querySelector('.th')`))
  await ev(`await clk('Rozpocznij albo zaplanuj','.desk-golive'); await w(600); return 1`)
  await shot('5-okno-startu.png')
  ok('okno startu na 1366×768: prawa kolumna go nie zasłania', await ev(`const r=document.querySelector('.gl').getBoundingClientRect(); return !!document.elementFromPoint(r.right-30,r.y+30)?.closest('.gl')`))
  await ev(`document.querySelector('.gl-thumb').click(); await w(900); return 1`)
  ok('z okna startu też da się zmienić miniaturę', await ev(`const r=document.querySelector('.th').getBoundingClientRect(); return !!document.elementFromPoint(r.x+r.width/2,r.y+20)?.closest('.th')`))
} catch (e) { ok('przebieg testu', false, e.message); await shot('blad.png').catch(() => {}) }
ok('brak wyjątków w aplikacji', !errors.length, errors.slice(0, 3).join(' || '))
console.log(`\n${results.filter(Boolean).length}/${results.length} OK\nZrzuty: ${shots}`)
ws.close(); proc.kill(); yt.close()
await wait(1000)
process.exit(results.every(Boolean) ? 0 : 1)
