// Pełny test: ukryta aplikacja, kamera testowa, podstawiony YouTube, lokalny serwer RTMP, pośrednik do zerwania łącza.
// Wszystko klikane przez przyciski w interfejsie. Bez prawdziwych usług. Po npm run build: node tests/electron/test-e2e-stream.mjs
// Koder: KNS_E2E_ENCODER=native (natywny, po npm run build:native) — domyślnie „gpu”.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const project = process.cwd()
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-e2e-'))
const dir = path.join(out, 'e2e-stream'), profile = path.join(dir, 'profil')
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true })
const ffmpeg = path.join(project, 'node_modules/ffmpeg-static/ffmpeg.exe')
const wait = ms => new Promise(r => setTimeout(r, ms))
const SINK = 19391, PROXY = 19392, YT = 19393
const results = []
const ok = (name, cond, extra = '') => { results.push({ name, ok: !!cond, extra }); console.log((cond ? 'OK   ' : 'BŁĄD ') + name + (extra ? ' — ' + extra : '')) }

/* ---------- podstawiony YouTube ---------- */
const calls = [], streams = [], broadcasts = []
let id = 0
const yt = http.createServer(async (req, res) => {
  let body = ''
  for await (const ch of req) body += ch
  const url = new URL(req.url, 'http://x')
  const send = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
  if (url.pathname === '/token') return send({ access_token: 'acc', refresh_token: 'ref', expires_in: 3600 })
  const p = url.pathname.replace('/youtube/v3', '')
  calls.push(req.method + ' ' + p + (url.searchParams.get('broadcastStatus') ? ' ' + url.searchParams.get('broadcastStatus') : ''))
  if (p === '/channels') return send({ items: [{ id: 'UC1', snippet: { title: 'Kanał testowy' } }] })
  if (p === '/liveStreams' && req.method === 'POST') {
    const b = JSON.parse(body)
    const s = { id: 'S' + ++id, snippet: b.snippet, cdn: { ingestionInfo: { ingestionAddress: `rtmp://127.0.0.1:${PROXY}/live2`, streamName: 'k' } }, status: { streamStatus: 'inactive', healthStatus: { status: 'noData' } }, contentDetails: b.contentDetails }
    streams.push(s); return send(s)
  }
  if (p === '/liveStreams') {
    const act = upstream > 0 && !cut
    for (const s of streams) { s.status.streamStatus = act ? 'active' : 'inactive'; s.status.healthStatus.status = act ? 'good' : 'noData' }
    if (act) for (const b of broadcasts) if (b.contentDetails.enableAutoStart && b.status.lifeCycleStatus === 'ready') b.status.lifeCycleStatus = 'live'
    return send({ items: streams })
  }
  if (p === '/liveBroadcasts' && req.method === 'POST') { const b = JSON.parse(body); const x = { id: 'B' + ++id, snippet: b.snippet, status: { ...b.status, lifeCycleStatus: 'created' }, contentDetails: b.contentDetails }; broadcasts.push(x); return send(x) }
  if (p === '/liveBroadcasts/bind') { const x = broadcasts.find(b => b.id === url.searchParams.get('id')); x.contentDetails.boundStreamId = url.searchParams.get('streamId'); x.status.lifeCycleStatus = 'ready'; return send(x) }
  if (p === '/liveBroadcasts/transition') { const x = broadcasts.find(b => b.id === url.searchParams.get('id')); x.status.lifeCycleStatus = url.searchParams.get('broadcastStatus'); return send(x) }
  if (p === '/liveBroadcasts' && req.method === 'GET') {
    const of = { upcoming: ['created', 'ready', 'testing'], active: ['liveStarting', 'live'] }[url.searchParams.get('broadcastStatus')]
    return send({ items: broadcasts.filter(b => !of || of.includes(b.status.lifeCycleStatus)) })
  }
  if (p === '/videos') return send({ items: [] })
  send({ error: { message: 'nie ma ' + p } }, 404)
})
await new Promise(r => yt.listen(YT, '127.0.0.1', r))

/* ---------- RTMP i pośrednik ---------- */
let sink = null, parts = 0, cut = false, upstream = 0
const held = new Set()
function startSink() {
  const file = path.join(dir, 'czesc' + ++parts + '.flv')
  sink = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-listen', '1', '-i', `rtmp://127.0.0.1:${SINK}/live2/k`, '-c', 'copy', '-y', file], { windowsHide: true, stdio: 'ignore' })
  return file
}
const proxy = net.createServer(client => {
  client.on('error', () => {})
  if (cut) { client.pause(); held.add(client); return }
  const up = net.connect(SINK, '127.0.0.1')
  upstream++
  client.on('error', () => up.destroy()); up.on('error', () => client.destroy())
  const pipe = (from, to) => from.on('data', b => { if (cut) from.pause(); else to.write(b) })
  pipe(client, up); pipe(up, client)
  client.on('close', () => { up.destroy() }); up.on('close', () => { upstream = Math.max(0, upstream - 1); client.destroy() })
  held.add(client); held.add(up)
})
await new Promise(r => proxy.listen(PROXY, '127.0.0.1', r))
const parts0 = startSink()
await wait(800)

/* ---------- aplikacja ---------- */
const env = { ...process.env, RZUTNIK_HIDDEN: '1', KNS_CUE_BASE: 'http://127.0.0.1:9', KNS_YT_BASE: `http://127.0.0.1:${YT}` }
delete env.ELECTRON_RUN_AS_NODE
const proc = spawn(path.join(project, 'node_modules/electron/dist/electron.exe'), ['.', '--user-data-dir=' + profile, '--remote-debugging-port=9334', '--use-fake-device-for-media-stream', '--disable-features=MediaFoundationD3D11VideoCapture', '--use-fake-ui-for-media-stream'], { cwd: project, env, stdio: 'ignore' })
let target
for (let i = 0; i < 40 && !target; i++) { await wait(500); try { target = (await (await fetch('http://127.0.0.1:9334/json')).json()).find(t => t.type === 'page' && !/output|stage/i.test(t.url)) } catch { /* startuje */ } }
if (!target) { proc.kill(); throw new Error('Brak okna') }
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise(r => ws.addEventListener('open', r))
let n = 0
const pending = new Map(), errors = []
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300))
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' ').slice(0, 300))
})
const send = (method, params = {}) => new Promise(r => { const i = ++n; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const HELP = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const $$=s=>[...document.querySelectorAll(s)];
const byText=(t,s='button')=>$$(s).find(b=>b.innerText.trim()===t)||$$(s).find(b=>b.innerText.includes(t));
const clk=async(t,s)=>{const b=byText(t,s); if(!b) throw new Error('nie ma przycisku: '+t); b.click(); await w(250); return true};
const setv=async(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));await w(120)};
const st=window.rzutnikStream?.studio, s=window.rzutnik;`
const ev = async x => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${HELP}${x}})()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'błąd'); return r.result?.result?.value }
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64')) }
const until = async (x, ms = 20000) => { const e = Date.now() + ms; for (;;) { if (await ev(x)) return true; if (Date.now() > e) return false; await wait(300) } }
const answerYes = () => ev(`await w(250); const b=$$('.ask-panel button').find(x=>x.innerText.trim()==='Tak'); if(!b) throw new Error('brak okna pytania'); b.click(); await w(300); return 1`)

try {
  await wait(1500)
  await ev(`s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.streamEngine='studio'; s.settings.runBar=true; s.settings.ovlMore=true; s.settings.railFolded=false; s.settings.deskLayout='cols'; s.settings.cdLook={...(s.settings.cdLook||{}),title:'STARY NAPIS'}; s.settings.streamFps=30; s.settings.streamQuality='720'; s.settings.streamEncoder=${JSON.stringify(process.env.KNS_E2E_ENCODER || 'gpu')}; s.role.value='stream'; await w(3000); return 1`)

  /* ---------- Studio bez konfiguracji ---------- */
  await ev(`await clk('Odliczanie','.desk-scenes button'); await w(400); return 1`)
  ok('Odliczanie: kafelki presetów', await ev(`return $$('.pz-card').length>=2`), await ev(`return $$('.pz-card').map(c=>c.innerText.replace(/\\s+/g,' ')).join(' | ')`))
  ok('Odliczanie: brak pól konfiguracji w Studio', await ev(`return !$$('.desk-stage-rest input').some(i=>/ZACZYNAMY/.test(i.placeholder))&&!$$('.desk-stage-rest .desk-layouts').length&&!$$('.desk-bgs').length`))
  ok('stary wygląd przeniesiony do presetu', await ev(`return s.settings.studioPresets.some(p=>p.kind==='cd'&&p.data.title==='STARY NAPIS')`))
  ok('zegar odliczania zostaje w Studio', await ev(`return !!byText('10 min','.desk-opt-group button')`))
  await ev(`await clk('Koniec','.desk-scenes button'); await w(300); return 1`)
  ok('Koniec: kafelki bez pól', await ev(`return $$('.pz-card').length>=2&&!$$('.desk-stage-rest .desk-bgs').length`))
  await ev(`await clk('Kamera','.desk-scenes button'); await clk('Baner','.ovl-btn'); await w(300); return 1`)
  ok('Baner: kafelki, bez edytora i bez czerwonego pytania', await ev(`return $$('.pz-card').length>=2&&!$$('.desk-banner').length&&!$$('.ovl-ask').length`))
  ok('Baner: włączenie nie idzie na wizję', await ev(`return st.preview.endOvl&&!st.program.endOvl`))
  await shot('1-studio-baner.png')
  await ev(`await clk('Baner','.ovl-btn'); await w(200); return 1`)

  /* ---------- każdy układ i tło rysują się bez błędu ---------- */
  ok('odsłuch: włącza się (miks transmisji w słuchawkach), ma głośność, wyłącza się', await ev(`const u=window.rzutnikStream; await u.setMonitor(true); await new Promise(r=>setTimeout(r,400)); const a=u.monitorInfo(); await u.setMonitor(false); await new Promise(r=>setTimeout(r,400)); const b=u.monitorInfo(); return (a.on&&a.playing&&a.gain>0.5&&!b.on&&!b.playing&&b.gain<0.05)||JSON.stringify({a,b})`)===true)
  ok('wszystkie układy i tła rysują się', await ev(`const T=window.rzutnikStream.presetThumb, bgs=['szczyt','swit','noc','zar','krem','piasek','czern','paper','sketch','colors'], base={title:'A',done:'B',sub:'C',brand:'D',foot:'{nabożeństwo}',accent:'#f6a836',show:'text',draw:false,dim:0}; let n=0; for(const bg of bgs){ for(const layout of ['rock','edit','chat','top','center','split','poster','bar','minimal']) for(const timer of ['blob','bubble','pill','flip','plain']){T({id:'x',name:'',desc:'',kind:'cd',data:{...base,bg,layout,timer}});n++} for(const layout of ['rock','edit','cards','side','center']){T({id:'x',name:'',desc:'',kind:'end',data:{...base,bg,layout}});n++}for(const layout of ['side','float','frame']) for(const banner of [true,false]){T({id:'x',name:'',desc:'',kind:'life',data:{...base,bg,layout,banner,qr:'none',link:''}});n++} } return n>400`))

  ok('obwódka: działa w każdym rodzaju, napisy w dymku jej nie mają', await ev(`const T=window.rzutnikStream.presetThumb, at=st.countdownTo; st.countdownTo=0; const O='#ff00ff', look={bg:'noc',title:'A',done:'B',brand:'C',foot:'',sub:'',layout:'rock',timer:'plain',accent:'#f6a836',show:'ann',draw:false,dim:0,c1:'#000',c2:'#000',image:'',photo:'',ink:'#ffffff'}, ban={style:'rock',title:'A',sub:'B',note:'',qr:'none',link:'',color:'#f6a836'}, kinds=[['cd',o=>({...look,outline:o})],['end',o=>({...look,outline:o})],['life',o=>({...look,layout:'side',banner:true,ann:false,events:false,qr:'none',outline:o})],['banner',o=>({banner:{...ban,outline:o},queue:[],cycle:false,sec:10})],['prayer',o=>({style:'rock',head:'A',text:'B',sub:'',link:'',label:'',outline:o})],['lower',o=>({style:'rock',name:'A',sub:'B',color:'#f6a836',logo:true,outline:o})]]; const same=(k,d)=>T({id:'x',name:'',desc:'',kind:k,data:d(O)})===T({id:'x',name:'',desc:'',kind:k,data:d('')}); const off=kinds.filter(([k,d])=>same(k,d)).map(([k])=>k); const bubble=same('cd',o=>({...look,layout:'chat',brand:'',outline:o})); st.countdownTo=at; return !off.length&&bubble||JSON.stringify({off,bubble})`)===true)

  /* ---------- Przygotowanie: po jednym nowym presecie każdego rodzaju ---------- */
  await ev(`s.settings.railFolded=false; await w(300); await clk('Przygotowanie','.desk-mode button'); await w(500); return 1`)
  ok('Przygotowanie otwarte, sceny schowane', await ev(`return !!document.querySelector('.prep')&&!document.querySelector('.desk-scenes')`))
  const makers = [
    ['Odliczanie', 'Duży zegar test', 'Przed nabożeństwem', `await setv($$('.desk-cd-text input')[0],'TEST ZEGAR'); document.querySelector('[aria-label="Kolor obwódki #000000"]').click(); await clk('Duży zegar','.desk-layout'); await clk('Piasek','.desk-bg');`],
    ['Koniec', 'Koniec kamera', 'Z kamerą w tle', `await clk('Bez kodów','.desk-layout'); await clk('Kamera','.desk-bg'); await setv($$('.desk-cd-text input')[0],'TEST KONIEC');`],
    ['Baner', 'Zbiórka test', 'Po kazaniu', `await setv($$('.desk-cd-text input')[0],'TEST BANER'); await clk('Pasek','.desk-layout');`],
    ['Modlitwa', 'Modlitwa test', 'Czas modlitwy', `await setv($$('.desk-cd-text input')[1],'TEST MODLITWA');`],
    ['Pasek mówcy', 'Gość test', 'Gość z daleka', `await setv($$('.desk-cd-text input')[0],'TEST MÓWCA'); await setv($$('.desk-cd-text input')[1],'Gość specjalny');`],
  ]
  for (const [kind, name, desc, edit] of makers) {
    await ev(`await clk(${JSON.stringify(kind)},'.prep-kinds button'); await clk('Nowy preset','.prep-add'); await w(300); const f=$$('.prep-head input'); await setv(f[0],${JSON.stringify(name)}); await setv(f[1],${JSON.stringify(desc)}); ${edit} await w(300); return 1`)
    ok(`Przygotowanie: utworzony „${name}”`, await ev(`return s.settings.studioPresets.some(p=>p.name===${JSON.stringify(name)}&&p.desc===${JSON.stringify(desc)})`))
  }
  ok('obwódka z kreatora zapisana w presecie', await ev(`return s.settings.studioPresets.find(x=>x.name==='Duży zegar test').data.outline==='#000000'`))
  ok('edycja trafia do presetu, nie do ustawień', await ev(`const p=s.settings.studioPresets.find(x=>x.name==='Duży zegar test'); return p.data.title==='TEST ZEGAR'&&p.data.layout==='center'&&s.settings.cdLook.title!=='TEST ZEGAR'`))
  ok('duży podgląd presetu coś rysuje', await ev(`const c=document.querySelector('.prep-canvas'); const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let v=new Set(); for(let i=0;i<d.length;i+=4001)v.add(d[i]); return v.size>4`))
  await shot('2-przygotowanie.png')
  /* ---------- zdjęcie mówcy na pasku: PNG z przezroczystymi marginesami ---------- */
  const facePng = await ev(`const c=document.createElement('canvas'); c.width=400; c.height=500; const p=c.getContext('2d'); p.fillStyle='#ff0000'; p.fillRect(100,50,200,400); return c.toDataURL('image/png').split(',')[1]`)
  const faceFile = path.join(os.tmpdir(), 'kns-e2e-mowca.png'); fs.writeFileSync(faceFile, Buffer.from(facePng, 'base64'))
  await ev(`s.items.value.push({id:'e2e-face',lib:'stream',type:'image',path:${JSON.stringify(faceFile.split(path.sep).join('/'))},name:'Mówca e2e'}); await clk('Pasek mówcy','.prep-kinds button'); await clk('Nowy preset','.prep-add'); await w(300); await setv($$('.prep-head input')[0],'Zdjęcie test'); s.settings.studioPresets.find(x=>x.name==='Zdjęcie test').data.photo='e2e-face'; await w(600); return 1`)
  const face = await ev(`const c=document.querySelector('.prep-canvas'); const d=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height).data; let box=[1e9,0,1e9,0]; for(let i=0;i<d.length;i+=4) if(d[i]>220&&d[i+1]<40&&d[i+2]<40){const x=(i/4)%c.width,y=Math.floor(i/4/c.width); box=[Math.min(box[0],x),Math.max(box[1],x),Math.min(box[2],y),Math.max(box[3],y)]} return {box,w:c.width}`)
  ok('zdjęcie mówcy: wychodzi nad pasek, marginesy przycięte', face.box[2] < 415 && face.box[0] < 110 && Math.abs((face.box[1] - face.box[0]) / (face.box[3] - face.box[2]) - 0.64) < 0.05, JSON.stringify(face)) // góra paska: y=415, popiersie 78% z obrazu 1:2 tylko po przycięciu marginesów
  /* ---------- galeria mówców i karta kazania ---------- */
  ok('karta kazania: w odliczaniu tak, w Życiu kościoła nie', await ev(`const T=window.rzutnikStream.presetThumb, saved=s.services.value, hid=st.hidden, d=new Date(), day=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); s.services.value=[...saved,{id:'e2e-kaz',date:day,time:'23:59',speaker:'Piotr',sermonTitle:'Test',passage:'J 3:16'}]; const cd=()=>T({id:'x',name:'',desc:'',kind:'cd',data:{...s.settings.cdLook,layout:'rock',show:'ann',draw:false}}), life=()=>T({id:'x',name:'',desc:'',kind:'life',data:{bg:'noc',layout:'frame',ann:true,events:false,banner:false,draw:false,dim:0,qr:'none',c1:'#000',c2:'#000',image:''}}); st.hidden=[...hid.filter(x=>x!=='sermon')]; const a=cd(), l1=life(); st.hidden=[...hid,'sermon']; const b=cd(), l2=life(); s.services.value=saved; st.hidden=hid; return a!==b&&l1===l2`))
  ok('galeria: zdjęcie mówcy z nabożeństwa, krótsze imię też pasuje, wybrane drugie', await ev(`const u=window.rzutnikStream, near=window.rzutnik.services.value; s.settings.speakerPhotos=[{id:'g1',name:'Piotr Gruchała',pic:'e2e-none'},{id:'g2',name:'Piotr Gruchała',pic:'e2e-face'},{id:'g3',name:'Ktoś Inny',pic:'e2e-none'}]; s.settings.lowerLook={...s.settings.lowerLook,name:'Piotr',photo:'@speaker'}; const first=u.lowerNow().pic; u.choosePhoto(s.settings.speakerPhotos[1]); const second=u.lowerNow().pic; return first==='e2e-none'&&second==='e2e-face'&&s.settings.speakerPhotos[2].on!==true`))
  ok('karta kazania: własne zdjęcie, niezależne od paska mówcy', await ev(`const u=window.rzutnikStream, keep=s.settings.speakerPhotos; s.settings.cardPhotos=[]; const none=u.cardPic('Piotr Gruchała'); u.setCardPic('Piotr Gruchała','e2e-card'); const hit=u.cardPic('Piotr'), other=u.cardPic('Ktoś Inny'), bar=u.speakerPic('Piotr'); u.setCardPic('Piotr Gruchała',''); const off=u.cardPic('Piotr'); s.settings.speakerPhotos=keep; return none===''&&hit==='e2e-card'&&other===''&&bar!=='e2e-card'&&off===''`))
  await ev(`const p=s.settings.studioPresets.find(x=>x.name==='Zdjęcie test'); s.settings.studioPresets=s.settings.studioPresets.filter(x=>x!==p); s.items.value=s.items.value.filter(x=>x.id!=='e2e-face'); s.settings.speakerPhotos=[]; return 1`)
  /* ---------- baner z grafiki ---------- */
  const picFile = path.join(os.tmpdir(), 'kns-e2e-baner.png').split(path.sep).join('/')
  fs.writeFileSync(picFile, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP8z8DAwMDAAAAJBgEBvdYgcQAAAABJRU5ErkJggg==', 'base64'))
  await ev(`s.items.value.push({id:'e2e-pic',lib:'stream',type:'image',path:${JSON.stringify(picFile)},title:'Baner e2e'}); await clk('Baner','.prep-kinds button'); await clk('Nowy preset','.prep-add'); await w(300); await setv($$('.prep-head input')[0],'Grafika test'); await clk('Grafika','.desk-banner button'); await w(300); return 1`)
  ok('baner z grafiki: bez pól napisów, z wyborem grafiki', await ev(`return !!document.querySelector('[aria-label="Grafika banera"]')&&!$$('.desk-banner .desk-cd-text').length&&!document.querySelector('[aria-label="Kolor banera"]')`))
  const count = `const c=document.querySelector('.prep-canvas'); const d=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height).data; let red=0,box=[1e9,0,1e9,0]; for(let i=0;i<d.length;i+=4) if(d[i]>220&&d[i+1]<40&&d[i+2]<40){red++; const x=(i/4)%c.width,y=Math.floor(i/4/c.width); box=[Math.min(box[0],x),Math.max(box[1],x),Math.min(box[2],y),Math.max(box[3],y)]}`
  const place = async id => ev(`const sel=document.querySelector('[aria-label="Grafika banera"]'); sel.value='e2e-pic'; sel.dispatchEvent(new Event('change')); await clk(${JSON.stringify(id)},'.desk-banner button'); await w(500); ${count} return {red,box,w:c.width,h:c.height}`)
  const pBottom = await place('Na dole'), pCorner = await place('W rogu'), pFull = await place('Cały kadr')
  ok('baner z grafiki: trzy miejsca rysują się w swoich polach', pBottom.red > 0 && pBottom.box[3] > pBottom.h * 0.88 && pCorner.box[0] > pCorner.w / 2 && pFull.red > pBottom.red, JSON.stringify([pBottom, pCorner, pFull]))
  await shot('2-baner-grafika.png')
  ok('baner z grafiki: zapisany w presecie', await ev(`const d=s.settings.studioPresets.find(x=>x.name==='Grafika test').data.banner; return d.pic==='e2e-pic'&&d.place==='full'&&d.style==='image'`))
  await ev(`const p=s.settings.studioPresets.find(x=>x.name==='Grafika test'); s.settings.studioPresets=s.settings.studioPresets.filter(x=>x!==p); s.items.value=s.items.value.filter(x=>x.id!=='e2e-pic'); return 1`)
  await ev(`await clk('Baner','.prep-kinds button'); await w(300); await clk('Duplikuj','.prep-head button'); await w(200); return 1`)
  ok('Duplikuj', await ev(`return s.settings.studioPresets.some(p=>/\\(kopia\\)/.test(p.name))`))
  await ev(`await clk('Usuń','.prep-head button'); return 1`); await answerYes()
  ok('Usuń (z pytaniem)', await ev(`await w(200); return !s.settings.studioPresets.some(p=>/\\(kopia\\)/.test(p.name))`))
  await ev(`s.settings.railFolded=false; await w(300); await clk('Studio','.desk-mode button'); await w(500); return 1`)

  ok('karta kazania: kliknięcie pokazuje ją od razu', await ev(`const saved=s.services.value, pg=st.program.scene, hid=st.hidden, d=new Date(), day=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); s.services.value=[...saved,{id:'e2e-kaz2',date:day,time:'23:59',speaker:'Piotr',sermonTitle:'Test',passage:''}]; st.hidden=hid.filter(x=>x!=='sermon'); st.program.scene='countdown'; await w(200); window.rzutnikStream.showSlide('sermon'); await w(900); const seen=st.slideId; st.program.scene=pg; s.services.value=saved; st.hidden=hid; return seen==='sermon'||seen`)===true)
  ok('Teraz gra: plakietka tylko gdy muzyka gra i jest włączona', await ev(`const u=window.rzutnikStream, keep=[u.music.current,u.music.playing,s.settings.musicList]; s.settings.musicList=[{id:'e2e-m',name:'Utwór testowy.mp3',path:'x'}]; u.music.current='e2e-m'; const pixels=(tag,playing)=>{const c=document.createElement('canvas'); c.width=1920; c.height=1080; const x=c.getContext('2d',{willReadFrequently:true}); u.music.playing=playing; const prev=u.paintOn(x,{...st.program,musicTag:tag}); const t=performance.now(); u.musicTag(t); u.musicTag(t+500); u.paintOn(prev.ctx,prev.look); const d=x.getImageData(1000,0,920,200).data; let n=0; for(let i=0;i<d.length;i+=4) if(d[i]>230&&d[i+1]>150&&d[i+1]<190&&d[i+2]<80) n++; return n}; const on=pixels(true,true), notPlaying=pixels(true,false), notOn=pixels(false,true); u.music.current=keep[0]; u.music.playing=keep[1]; s.settings.musicList=keep[2]; return on>100&&notPlaying===0&&notOn===0||JSON.stringify({on,notPlaying,notOn})`)===true)

  /* ---------- przebieg: ujęcie czeka na „Na wizję”, gdy widać kamerę ---------- */
  await ev(`u=window.rzutnikStream; const cats=['inne','prowadzenie','ogloszenia','uwielbienie','modlitwa','kazanie','swiadectwo','wieczerza','chrzest','dzieci','porzadek','_end']; window.__looks=s.settings.runLooks; const all={}; for(const c of [...cats,...(s.services.value||[]).flatMap(x=>(x.program||[]).map(p=>p.category))]) all[c]={scene:'camera',shot:'Mównica',lyrics:false}; s.settings.runLooks=all; st.direct=false; u.setScene('camera'); u.take(); await w(300); document.querySelector('.run-chip.next').click(); await w(400); return 1`.replace('u=window', 'const u=window'))
  ok('Przygotuj: ujęcie czeka, kamera na wizji nie rusza', await ev(`return /Kamera pojedzie wtedy do ujęcia Mównica/.test(document.querySelector('.run-ready')?.innerText||'')`), await ev(`return document.querySelector('.run')?.innerText||'brak paska'`))
  ok('Przygotuj: „Na wizję” gotowe, choć obraz się nie zmienia', await ev(`const b=byText('Na wizję','.desk-take button'); return !b.disabled&&/ujęcie Mównica/.test(b.innerText+b.title)`), await ev(`return document.querySelector('.desk-take')?.innerText`))
  await ev(`await clk('Na wizję','.desk-take button'); await w(500); return 1`)
  ok('po „Na wizję” nic już nie czeka', await ev(`return !document.querySelector('.run-ready')&&byText('Na wizję','.desk-take button').disabled`))
  await ev(`s.settings.runLooks=window.__looks||{}; return 1`)

  /* ---------- start przez przyciski ---------- */
  await ev(`await clk('Połącz z YouTube','button'); await w(1500); return 1`)
  ok('YouTube połączony', await until(`return !!byText('Rozpocznij','.desk-golive')`, 10000))
  // (bez sprawdzania testowej kamery Chromium — jej „Requested device not found” przy starcie jest losowe i nie mówi nic o aplikacji)
  await ev(`await clk('Rozpocznij','.desk-golive'); await w(500); await clk('Rozpocznij teraz','.gl-go'); await w(600); const okb=document.querySelector('.ask-btns button.primary,.ask-btns button:last-child'); if(okb) okb.click(); return 1`)
  ok('transmisja ruszyła', await until(`return /NA ŻYWO/.test(document.querySelector('.desk-onair')?.innerText||'')`, 30000), await ev(`return (document.querySelector('.note.bad')?.innerText||'')+' '+(st.error||'')+' sprzęt:'+st.hardware`))
  ok('nowa transmisja bez auto-końca', broadcasts[0]?.contentDetails?.enableAutoStop === false)
  ok('YouTube przeszedł na żywo', await (async () => { for (let i = 0; i < 30; i++) { if (broadcasts[0]?.status.lifeCycleStatus === 'live') return true; await wait(1000) } return false })(), broadcasts[0]?.status.lifeCycleStatus)
  await wait(3000)

  /* ---------- przełączanie w trakcie: preset → podgląd → na wizję ---------- */
  await ev(`await clk('Odliczanie','.desk-scenes button'); await w(400); await clk('Duży zegar test','.pz-main'); await w(300); return 1`)
  ok('preset na podglądzie, wizja bez zmian', await ev(`return st.program.scene==='camera'&&s.settings.cdLook.title==='TEST ZEGAR'&&!!document.querySelector('.pz-card.on')`))
  ok('„Na wizję” gotowe', await ev(`return !byText('Na wizję','.desk-take button').disabled`))
  await ev(`await clk('Na wizję','.desk-take button'); await w(900); return 1`)
  ok('Odliczanie na wizji, kafelek czerwony', await ev(`return st.program.scene==='countdown'&&st.program.styles.cd.title==='TEST ZEGAR'&&!!document.querySelector('.pz-card.live')`))
  await wait(4000); await shot('3-odliczanie-na-wizji.png')
  await ev(`await clk('Koniec','.desk-scenes button'); await w(400); await clk('Koniec kamera','.pz-main'); await clk('Na wizję','.desk-take button'); await w(900); return 1`)
  ok('Koniec na wizji', await ev(`return st.program.scene==='end'&&st.program.styles.end.title==='TEST KONIEC'`))
  await wait(4000)
  await ev(`await clk('Życie kościoła','.desk-scenes button'); await w(400); await clk('Krem','.pz-main'); await w(300); await clk('Na wizję','.desk-take button'); await w(1200); return 1`)
  ok('Życie kościoła na wizji w trakcie transmisji', await ev(`return st.program.scene==='life'&&st.program.styles.life.bg==='krem'&&!!document.querySelector('.pz-card.live')`))
  await wait(3000)
  await ev(`await clk('Kamera','.desk-scenes button'); await clk('Na wizję','.desk-take button'); await w(700); await clk('Baner','.ovl-btn'); await w(400); await clk('Zbiórka test','.pz-main'); await w(300); return 1`)
  ok('baner na podglądzie, nie na wizji', await ev(`return st.preview.endOvl&&!st.program.endOvl`))
  ok('„Na wizję” przy banerze (jeden przycisk Na wizję)', await ev(`return !!byText('Na wizję','.desk-take button')`))
  await ev(`byText('Na wizję','.desk-take button').click(); await w(900); return 1`)
  ok('baner na wizji', await ev(`return st.program.endOvl&&st.program.banner.list[0].title==='TEST BANER'&&!!document.querySelector('.pz-card.live')`))
  await wait(4000)
  await ev(`const c=$$('.pz-card').find(x=>!x.classList.contains('live')); c.querySelector('.pz-main').click(); await w(400); return 1`)
  ok('inny baner: wizja stoi, przycisk gotowy', await ev(`return st.program.banner.list[0].title==='TEST BANER'&&!$$('.ovl-ask').length`))
  await ev(`await clk('Baner','.ovl-btn'); await w(400); return 1`)
  ok('wyłączenie banera od razu', await ev(`return !st.program.endOvl&&!st.preview.endOvl`))
  await ev(`await clk('Pasek mówcy','.ovl-btn'); await w(400); await clk('Gość test','.pz-main'); await w(400); return 1`)
  ok('pasek mówcy na podglądzie, nie na wizji', await ev(`return st.preview.lowerThird&&!st.program.lowerThird`))
  await ev(`byText('Na wizję','.desk-take button').click(); await w(900); return 1`)
  ok('pasek mówcy na wizji z kopią', await ev(`return st.program.lowerThird&&st.program.lowerLook.name==='TEST MÓWCA'&&!!document.querySelector('.pz-card.live')`))
  await wait(3000)
  await ev(`await clk('Pasek mówcy','.ovl-btn'); await w(400); return 1`)
  ok('wyłączenie paska od razu', await ev(`return !st.program.lowerThird&&!st.preview.lowerThird`))
  await ev(`await clk('Modlitwa','.ovl-btn'); await w(400); await clk('Modlitwa test','.pz-main'); await w(300); byText('Na wizję','.desk-take button').click(); await w(900); return 1`)
  ok('modlitwa na wizji z kopią', await ev(`return st.program.prayer&&st.program.prayerLook.text==='TEST MODLITWA'`))
  await wait(4000); await shot('4-modlitwa-na-wizji.png')
  await ev(`const p=s.settings.studioPresets.find(x=>x.name==='Modlitwa test'); s.settings.railFolded=false; await w(300); await clk('Przygotowanie','.desk-mode button'); await w(400); await clk('Modlitwa','.prep-kinds button'); await clk('Modlitwa test','.prep-list button'); await w(300); await setv($$('.desk-cd-text input')[1],'ZMIENIONA'); await w(300); await clk('Studio','.desk-mode button'); await w(400); return 1`)
  ok('edycja presetu na wizji nie rusza obrazu', await ev(`return st.program.prayerLook.text==='TEST MODLITWA'&&s.settings.prayerText==='ZMIENIONA'`))
  await ev(`await clk('Modlitwa','.ovl-btn'); await w(400); return 1`)

  /* ---------- zerwanie internetu w trakcie ---------- */
  cut = true
  const t0 = Date.now()
  ok('zerwanie wykryte', await until(`return /Nie ma połączenia z YouTube/.test(document.body.innerText)`, 25000), Math.round((Date.now() - t0) / 1000) + ' s')
  await shot('5-zerwane.png')
  await wait(45000) // dłużej niż minuta bez obrazu w sumie — auto-koniec by tu zamknął transmisję
  ok('transmisja na YouTube nadal trwa po przerwie', broadcasts[0].status.lifeCycleStatus === 'live', Math.round((Date.now() - t0) / 1000) + ' s przerwy')
  for (const c of held) c.destroy()
  held.clear(); upstream = 0
  try { sink.kill() } catch { /* zamknięty */ }
  await wait(600)
  startSink(); await wait(800)
  cut = false
  const t1 = Date.now()
  ok('nadawanie wróciło samo', await until(`return /NA ŻYWO/.test(document.querySelector('.desk-onair')?.innerText||'')&&!/Nie ma połączenia/.test(document.body.innerText)`, 40000), Math.round((Date.now() - t1) / 1000) + ' s')
  await wait(6000)
  await ev(`await clk('Odliczanie','.desk-scenes button'); await clk('Na wizję','.desk-take button'); await w(500); return 1`)
  await wait(4000)
  ok('statystyki po wznowieniu', await ev(`return /Wznowienia/.test(document.body.innerText)`))

  /* ---------- koniec ---------- */
  await ev(`await clk('Zakończ transmisję','.desk-stop'); return 1`); await answerYes()
  ok('koniec w aplikacji', await until(`return !document.querySelector('.desk-onair')`, 10000))
  ok('koniec na YouTube', await (async () => { for (let i = 0; i < 10; i++) { if (broadcasts[0].status.lifeCycleStatus === 'complete') return true; await wait(500) } return false })(), broadcasts[0].status.lifeCycleStatus)
  await shot('6-po-koncu.png')
  await wait(1500)
} catch (e) {
  ok('przebieg testu', false, e.message)
  await shot('blad.png').catch(() => {})
}
ok('brak błędów w konsoli aplikacji', !errors.length, errors.slice(0, 4).join(' || '))
fs.writeFileSync(path.join(dir, 'wynik.json'), JSON.stringify({ results, errors, calls: calls.filter(c => !/GET/.test(c)) }, null, 1))
const bad = results.filter(r => !r.ok)
console.log(`\n${results.length - bad.length}/${results.length} OK`)
ws.close(); proc.kill(); try { sink.kill() } catch { /* zamknięty */ }
proxy.close(); yt.close(); for (const c of held) c.destroy()
await wait(1500)
process.exit(bad.length ? 1 : 0)
