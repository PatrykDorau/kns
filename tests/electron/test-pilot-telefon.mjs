// Pilot kamer na telefonie od końca do końca: ukryta aplikacja z udawanym gimbalem i kamerą, prawdziwa strona web/public/kamery.html
// w drugim oknie (jak telefon), a zamiast bazy lokalny przekaźnik (protokół Supabase Realtime). Nic nie wychodzi do internetu
// przez kanał pilota. Po npm run build: node tests/electron/test-pilot-telefon.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { WebSocketServer } from 'ws'
const { startFakeAtem } = createRequire(import.meta.url)('./fake-atem.cjs')

const project = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-pilot-'))
const APP = 9374, TEL = 9375, WEB = 19474
const electron = path.join(project, 'node_modules/electron/dist/electron.exe')
const wait = ms => new Promise(r => setTimeout(r, ms))
const results = [], ok = (name, cond, extra = '') => { results.push(!!cond); console.log((cond ? 'OK   ' : 'BŁĄD ') + name + (extra ? ' — ' + extra : '')) }

/* ---------- strona telefonu i przekaźnik ---------- */
const RELAY = `ws://127.0.0.1:${WEB}/rt`
const PATCH = `(()=>{if(window.__rt)return;window.__rt=1;const W=window.WebSocket;window.WebSocket=class extends W{constructor(u,p){super(/realtime\\/v1/.test(String(u))?'${RELAY}':u,p)}}})()`
const web = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/sb.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(fs.readFileSync(path.join(project, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js')))
  if (u.pathname !== '/kamery') return res.writeHead(404).end()
  const noRtc = u.searchParams.has('nortc') ? 'window.RTCPeerConnection=class{constructor(){throw new Error("brak")}};' : ''
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(fs.readFileSync(path.join(project, 'web/public/kamery.html'), 'utf8')
    .replace(/https:\/\/cdn\.jsdelivr[^"]+/, '/sb.js').replace('<script src', () => `<script>${noRtc}${PATCH}</script><script src`))
})
const wss = new WebSocketServer({ server: web, path: '/rt' })
const joined = new Map() // gniazdo → Set tematów
let relayed = []
wss.on('connection', s => {
  joined.set(s, new Map()); s.on('close', () => joined.delete(s))
  s.on('message', raw => {
    let m; try { m = JSON.parse(raw) } catch { return }
    const arr = Array.isArray(m), [join_ref, ref, topic, event, payload] = arr ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload]
    const put = (to, isArr, x) => to.send(JSON.stringify(isArr ? [x.join_ref ?? null, x.ref ?? null, x.topic, x.event, x.payload] : x))
    if (event === 'phx_join') joined.get(s).set(topic, arr)
    if (event === 'phx_leave') joined.get(s).delete(topic)
    if (event === 'broadcast') { if (/kamery-/.test(topic)) relayed.push(payload.payload?.t); for (const [o, t] of joined) if (o !== s && t.has(topic)) put(o, t.get(topic), { topic, event, payload }); return }
    put(s, arr, { join_ref, ref, topic, event: 'phx_reply', payload: { status: 'ok', response: event === 'phx_join' ? { postgres_changes: [] } : {} } })
  })
})
await new Promise(r => web.listen(WEB, '127.0.0.1', r))

/* ---------- dwa okna ---------- */
const env = { ...process.env, RZUTNIK_HIDDEN: '1', KNS_CUE_BASE: 'http://127.0.0.1:9', KNS_YT_BASE: 'http://127.0.0.1:9' }
delete env.ELECTRON_RUN_AS_NODE
fs.writeFileSync(path.join(dir, 'telefon.cjs'), `const {app,BrowserWindow}=require('electron');app.setPath('userData',__dirname+'/tel');app.whenReady().then(()=>{const w=new BrowserWindow({show:false,width:390,height:844,webPreferences:{offscreen:true,backgroundThrottling:false}});w.loadURL('about:blank')})`)
const flags = ['--disable-features=WebRtcHideLocalIpsWithMdns']
const app = spawn(electron, ['.', '--user-data-dir=' + path.join(dir, 'profil'), '--remote-debugging-port=' + APP, '--use-fake-device-for-media-stream', '--disable-features=MediaFoundationD3D11VideoCapture', '--use-fake-ui-for-media-stream', ...flags], { cwd: project, env, stdio: 'ignore' })
const tel = spawn(electron, [path.join(dir, 'telefon.cjs'), '--remote-debugging-port=' + TEL, ...flags], { env, stdio: 'ignore' })
const errors = []
async function attach(port, first) {
  let t
  for (let i = 0; i < 60 && !t; i++) { await wait(300); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page' && !/output|stage/i.test(x.url)) } catch { /* startuje */ } }
  if (!t) throw new Error('Brak okna ' + port)
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r))
  let n = 0; const pend = new Map()
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id) } if (m.method === 'Runtime.exceptionThrown') errors.push(port + ': ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 250)) })
  const send = (method, params = {}) => new Promise(r => { const i = ++n; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Runtime.enable'); await send('Page.enable')
  if (first) { await send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH }); await send('Page.reload'); await wait(2500) }
  const ev = async x => { const r = await send('Runtime.evaluate', { expression: `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms)),$$=s=>[...document.querySelectorAll(s)];${x}})()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'błąd'); return r.result?.result?.value }
  const until = async (x, ms = 12000) => { const end = Date.now() + ms; for (;;) { if (await ev(x).catch(() => false)) return true; if (Date.now() > end) return false; await wait(200) } }
  const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64')) }
  const size = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
  return { send, ev, until, shot, size }
}
const quit = async () => { app.kill(); tel.kill(); wss.close(); web.close(); await wait(300) }

try {
  const [A, T] = await Promise.all([attach(APP, true), attach(TEL, false)])
  // atrapa gimbala: potwierdza polecenia i zapisuje, co dostała (z czasem)
  await A.size(1366, 768)
  await A.ev(`const s=window.rzutnik;
    const crc=(b,n,c,p)=>{for(let i=0;i<n;i++){c^=b[i];for(let k=0;k<8;k++)c=c&1?(c>>>1)^p:c>>>1}return c};
    const build=(set,id,data,seq=0,attr=0,src=4)=>{const len=13+data.length,f=new Uint8Array(len);f[0]=0x55;f[1]=len;f[2]=4;f[3]=crc(f,3,0x77,0x8c);f[4]=src;f[5]=2;f[6]=seq&255;f[7]=seq>>8;f[8]=attr;f[9]=set;f[10]=id;f.set(data,11);const c=crc(f,len-2,0x3692,0x8408);f[len-2]=c&255;f[len-1]=c>>8;return f};
    const le=v=>[v&255,(v>>8)&255]; window.__got=[]; let heard=null;
    const say=f=>setTimeout(()=>heard&&heard({target:{value:new DataView(f.buffer)}}),2);
    const wr={async writeValueWithoutResponse(b){ const d=new DataView(b.buffer,b.byteOffset+11); if(b[9]===4&&b[10]===0x14){window.__got.push({t:'goto',at:Date.now(),y:d.getInt16(0,true)/10}); say(build(4,0x14,[0],b[6]|b[7]<<8,0x80))} if(b[9]===4&&b[10]===0x0c) window.__got.push({t:'speed',at:Date.now(),y:d.getInt16(0,true),p:d.getInt16(4,true)}); if(b[9]===4&&b[10]===0x2f) window.__got.push({t:b[5]===0xdf?'zoom':'focus',at:Date.now()}) }};
    window.__motor=(src,st=3)=>say(build(4,0x2f,[9,src===0xdf?2:0,st,0,8,0,0],0,0,src)); // silnik F (0xbf) albo Z (0xdf) zgłasza stan i pozycję 2048
    setInterval(()=>say(build(4,5,[...le(1800),...le(0),...le(100)])),300);
    const no={addEventListener(_,f){heard=f},removeEventListener(){},async startNotifications(){}};
    const dev={name:'DJI RS4-TEST',addEventListener(){},gatt:{disconnect(){},async connect(){return{async getPrimaryService(){return{async getCharacteristic(i){return i===0xfff5?wr:no}}}}}}};
    Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async()=>dev},configurable:true});
    const pic=c=>{const k=document.createElement('canvas');k.width=240;k.height=135;const x=k.getContext('2d');x.fillStyle=c;x.fillRect(0,0,240,135);x.fillStyle='#fff';x.fillRect(90,40,60,70);return k.toDataURL('image/jpeg',.7)};
    s.settings.gimbalShots={'DJI RS4-TEST':[{name:'Mównica',yaw:-12,pitch:2,color:'#f2a53c',thumb:pic('#456')},{name:'Zespół',yaw:14,pitch:-3,color:'#3ec7b0',thumb:pic('#654')},{name:'Sala',yaw:18,pitch:-2,color:'#6ea8ff'}]}; s.settings.gimbalNames={'DJI RS4-TEST':'Kamera 1'};
    s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.streamEngine='studio'; s.settings.deskLayout='cols'; s.settings.gimbalRemote=false; s.role.value='stream'; return 1`)
  await wait(3000)
  await A.ev(`$$('button').find(b=>b.innerText.trim()==='Później')?.click(); $$('.gchip')[0].click(); return 1`)
  ok('gimbal połączony', await A.until(`return !!document.querySelector('.cams-phone')`))
  await A.ev(`const u=window.rzutnikStream; let d; for(let i=0;i<40&&!d;i++){d=(await navigator.mediaDevices.enumerateDevices()).find(d=>d.kind==='videoinput'); if(!d) await w(250)} await u.setCamera(d.deviceId); u.setScene('camera'); u.take(); return 1`)

  /* ---------- kod QR przy gimbalu ---------- */
  await A.ev(`$$('button').find(b=>b.innerText.trim()==='Później')?.click(); document.querySelector('.cams-phone').click(); await w(400); return 1`)
  const url = await A.ev(`return document.querySelector('.cams-phone-box .pp-url input')?.value||''`)
  ok('przycisk „Telefon” pokazuje kod QR i włącza pilota', /\/kamery\?k=\w{10,}/.test(url) && await A.ev(`return !!document.querySelector('.cams-phone-box .pp-qr svg')&&window.rzutnik.settings.gimbalRemote===true`))
  const key = url.split('k=')[1], page = `http://127.0.0.1:${WEB}/kamery?k=${key}`

  /* ---------- telefon ---------- */
  await T.size(390, 844, true); await T.send('Page.navigate', { url: page })
  ok('telefon widzi kamerę i ujęcia', await T.until(`return document.querySelectorAll('#shots button[data-i]').length===3`), await T.ev(`return document.getElementById('stt').innerText`))
  ok('połączenie bezpośrednie', await T.until(`return document.getElementById('st').className==='ok'`), await T.ev(`return document.getElementById('stt').innerText`))
  ok('podgląd gra', await T.until(`const v=document.getElementById('vid'); return v.videoWidth>0&&document.getElementById('vmsg').classList.contains('hide')`), await T.ev(`const v=document.getElementById('vid'); return v.videoWidth+'x'+v.videoHeight`))
  ok('miniatury ujęć', await T.until(`return document.querySelectorAll('#shots img').length===2`))
  ok('aplikacja pokazuje, że telefon jest połączony', await A.until(`return /Telefon połączony/.test(document.querySelector('.pp-st')?.innerText||'')`)); await A.shot('okno-qr.png')
  await A.ev(`document.querySelector('.cams-phone-box .iconbtn').click(); return 1`)

  // co widać: średni kolor obrazu na telefonie
  const COLOR = `const v=document.getElementById('vid'),c=document.createElement('canvas');c.width=16;c.height=9;const x=c.getContext('2d');x.drawImage(v,0,0,16,9);const d=x.getImageData(0,0,16,9).data;let r=0,g=0,b=0;for(let i=0;i<d.length;i+=4){r+=d[i];g+=d[i+1];b+=d[i+2]}return [r,g,b].map(n=>Math.round(n/144))`
  const cam = await T.ev(COLOR); await T.shot('pion.png')
  await A.ev(`const u=window.rzutnikStream; u.setScene('countdown'); u.take(); return 1`); await wait(1800)
  const board = await T.ev(COLOR), far = (a, b) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0)
  ok('„Wizja” pokazuje to, co widzowie (plansza)', far(cam, board) > 40 && await T.ev(`return /Odliczanie/.test(document.getElementById('badge').innerText)`), cam + ' → ' + board + ', ' + await T.ev(`return document.getElementById('badge').innerText`)); await T.shot('plansza.png')
  await T.ev(`document.querySelector('#src [data-v=camera]').click(); return 1`); await wait(2000)
  const raw = await T.ev(COLOR)
  ok('„Kamera” pokazuje sam obraz z kamery', far(raw, board) > 40, String(raw))
  await T.ev(`document.querySelector('#src [data-v=program]').click(); return 1`)
  await A.ev(`const u=window.rzutnikStream; u.setScene('camera'); u.take(); return 1`)

  /* ---------- sterowanie ---------- */
  const box = async sel => T.ev(`const r=document.querySelector('${sel}').getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2,r.width]`)
  const touch = (type, x, y) => T.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  const tap = async sel => { const [x, y] = await box(sel); await touch('mousePressed', x, y); await touch('mouseReleased', x, y) }
  const got = () => A.ev(`return window.__got`), clear = () => A.ev(`window.__got=[]; return 1`)
  await clear(); await tap('#shots button[data-i="1"]'); await wait(700)
  ok('dotknięcie ujęcia wysyła kamerę', (await got()).some(g => g.t === 'goto' && Math.abs(g.y - 14) < 1), JSON.stringify((await got()).filter(g => g.t === 'goto')))
  const drag = async (dx, ms) => {
    await T.ev(`window.__t0=0; document.getElementById('stick').addEventListener('pointerdown',()=>{window.__t0=Date.now()},{once:true}); return 1`)
    const [x, y, wd] = await box('#stick'); await clear(); relayed = []
    await touch('mousePressed', x + dx * wd / 2, y); await wait(ms)
    await T.ev(`window.__t1=Date.now(); return 1`); await touch('mouseReleased', x + dx * wd / 2, y); await wait(900)
    const g = (await got()).filter(q => q.t === 'speed'), t0 = await T.ev(`return window.__t0`), t1 = await T.ev(`return window.__t1`)
    const move = g.filter(q => q.y), top = Math.max(0, ...move.map(q => Math.abs(q.y)))
    return { late: move.length ? move[0].at - t0 : null, stop: move.length ? move.at(-1).at - t1 : null, top, cloud: relayed.filter(t => t === 'drive').length }
  }
  const fast = await drag(0.9, 700)
  ok('joystick: ruch rusza od razu, prosto do komputera', fast.late !== null && fast.late < 120 && fast.cloud === 0, JSON.stringify(fast))
  ok('joystick: puszczenie zatrzymuje kamerę', fast.stop !== null && fast.stop < 700)
  await tap('#slow'); const slow = await drag(0.9, 700); await tap('#slow')
  ok('„Wolno” zwalnia ruch', slow.top > 0 && slow.top < fast.top * 0.5, slow.top + ' zamiast ' + fast.top)
  // przycisk pod palcem nie może zostać podmieniony, gdy w tym czasie przyjdzie nowy stan
  await clear(); const [sx, sy] = await box('#shots button[data-i="0"]')
  await touch('mousePressed', sx, sy); await A.ev(`window.rzutnikStream.setScene('end'); window.rzutnikStream.take(); return 1`); await wait(600); await touch('mouseReleased', sx, sy); await wait(600)
  ok('nowy stan w trakcie dotknięcia nie gubi kliknięcia', (await got()).some(g => g.t === 'goto' && Math.abs(g.y + 12) < 1))
  await A.ev(`const u=window.rzutnikStream; u.setScene('camera'); u.take(); return 1`)

  /* ---------- układ ---------- */
  const fits = () => T.ev(`const out=[]; for(const id of ['view','shots','stick','side','src']){const r=document.getElementById(id).getBoundingClientRect(); if(r.width<20||r.height<20||r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1) out.push(id+' '+[r.left,r.top,r.right,r.bottom].map(Math.round))} const a=document.getElementById('stick').getBoundingClientRect(), b=document.getElementById('view').getBoundingClientRect(); if(a.right>b.left+1&&a.left<b.right-1&&a.bottom>b.top+1&&a.top<b.bottom-1) out.push('joystick na podglądzie'); return out.join('; ')`)
  for (const [n, wd, h] of [['pion', 390, 844], ['maly', 360, 640], ['poziom', 844, 390], ['poziom-maly', 667, 375]]) { await T.size(wd, h, true); await wait(500); const bad = await fits(); ok(`układ ${n} ${wd}×${h}: wszystko na ekranie`, !bad, bad); await T.shot('uklad-' + n + '.png') }
  // dwa silniki: oba wiersze zawsze widać, a zamiast martwych przycisków jest powód
  const rows = () => T.ev(`return ['f','z'].map(k=>[!document.getElementById(k+'row').classList.contains('hide'),document.getElementById(k+'why').innerText,document.getElementById(k+'in').disabled].join()).join(' | ')`)
  const rowsAre = async want => { const end = Date.now() + 4000; let v; do { v = await rows(); if (v === want) break; await wait(150) } while (Date.now() < end); return v }
  let want = 'true,brak silnika,true | true,brak silnika,true', now = await rowsAre(want)
  ok('bez silników: Ostrość i Zoom widać, z powodem', now === want, now)
  await A.ev(`window.__motor(0xbf); window.__motor(0xdf); return 1`); want = 'true,ustaw w Streamie,true | true,,false'; now = await rowsAre(want)
  ok('silnik F bez ustawienia w Streamie: telefon mówi dlaczego', now === want, now)
  await A.ev(`window.rzutnik.settings.gimbalFocusCal={'DJI RS4-TEST':{rate:800,L:1500,o:1000,at:Date.now()}}; return 1`); want = 'true,,false | true,,false'; now = await rowsAre(want)
  ok('oba silniki gotowe', now === want, now); await T.shot('silniki.png')
  for (const [id, m] of [['fin', 'focus'], ['zin', 'zoom']]) {
    await clear(); const [x, y] = await box('#' + id); await touch('mousePressed', x, y); await wait(500); const t1 = Date.now(); await touch('mouseReleased', x, y); await wait(300)
    const g = (await got()).filter(q => ['focus', 'zoom'].includes(q.t)); ok(`przytrzymanie „+” rusza tylko silnik: ${m}`, g.length > 5 && g.every(q => q.t === m), g.length + ' poleceń')
  }
  // dwa palce naraz: joystick i zoom
  await clear(); { const [x, y, w] = await box('#stick'), [zx, zy] = await box('#zout'), a = { x: x + w * 0.4, y, id: 1 }, b = { x: zx, y: zy, id: 2 }, t = (type, touchPoints) => T.send('Input.dispatchTouchEvent', { type, touchPoints })
    await T.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await t('touchStart', [a]); await t('touchStart', [a, b]); await wait(700); const both = await got(); await t('touchEnd', []); await wait(900); await clear(); await wait(300); const after = await got()
    ok('dwa palce: joystick i zoom naraz, po puszczeniu oba stają', both.filter(q => q.t === 'speed' && q.y).length > 3 && both.filter(q => q.t === 'zoom').length > 5 && !after.some(q => q.t === 'speed' && q.y), both.length + ' / ' + after.length)
    await T.send('Emulation.setTouchEmulationEnabled', { enabled: false }) }
  // najciaśniej: dwie kamery, wszystkie przyciski i komunikat o baterii
  for (const [n, wd, h] of [['pelny-maly', 360, 640], ['pelny-poziom', 667, 375]]) {
    await T.size(wd, h, true); await wait(200)
    await T.ev(`const c={...cams[0],motors:['f','z'],focus:false,why:{f:'ustaw w Streamie',z:'skalibruj silnik'},af:'on',batt:12}; onMsg({t:'state',prog:'Cam 1',scene:'Kamera',cams:[c,{...c,k:99,name:'Kamera 2',air:true,batt:null}]}); await w(100); return 1`)
    const bad = await fits(); await T.shot('uklad-' + n + '.png'); ok(`układ ${n} ${wd}×${h}: wszystkie przyciski na ekranie`, !bad && await T.ev(`return $$('#side button').every(b=>{const r=b.getBoundingClientRect(); return r.height>=40&&r.bottom<=innerHeight&&r.right<=innerWidth})`), bad)
  }
  await T.size(844, 390, true); await tap('#view'); await wait(300)
  ok('dotknięcie podglądu — cały ekran', await T.ev(`const r=document.getElementById('view').getBoundingClientRect(); return r.width===innerWidth&&r.height===innerHeight`)); await T.shot('pelny.png')
  await tap('#view'); await T.size(390, 844, true)

  /* ---------- multiview z ATEM przez przejściówkę HDMI–USB ---------- */
  // atrapa przejściówki: siatka 4×4, każde okienko w innym kolorze; okienko 6 (drugi rząd, druga kolumna) — niebieskie
  const fake = await startFakeAtem(9910)
  await A.ev(`const md=navigator.mediaDevices,en=md.enumerateDevices.bind(md),gu=md.getUserMedia.bind(md);window.__mv={open:0,all:0};
    md.enumerateDevices=async()=>[...await en(),{kind:'videoinput',deviceId:'mv1',groupId:'',label:'USB Video'}];
    md.getUserMedia=async c=>{ if(c?.video?.deviceId?.exact!=='mv1') return gu(c); const k=document.createElement('canvas');k.width=1280;k.height=720;const x=k.getContext('2d');let n=0;
      const d=()=>{n++;for(let i=0;i<16;i++){x.fillStyle=i===5?'#1020f0':i%2?'#f02010':'#f0e010';x.fillRect(i%4*320,(i>>2)*180,320,180)}x.fillStyle='#fff';x.fillRect(n*7%300+330,190,10,10)};d();const t=setInterval(d,50),st=k.captureStream(30),tr=st.getVideoTracks()[0],stop=tr.stop.bind(tr);
      window.__mv.open++;window.__mv.all++;tr.stop=()=>{if(tr.readyState==='live'){window.__mv.open--;clearInterval(t)}stop()};return st};
    window.rzutnik.settings.gimbalAtem={'DJI RS4-TEST':1}; await window.rzutnik.api.atemConnect('127.0.0.1');
    document.querySelector('.cams-phone').click(); await w(200); $$('.pp-mv button').at(-1).click(); return 1`)
  ok('przed ustawieniem multiview telefon nie ma „Moja” i „Multi”', await T.ev(`return $$('#src [data-v=mine].hide,#src [data-v=multi].hide').length===2`))
  ok('lista przejściówek: jest przejściówka', await A.until(`return $$('.mv-dev option').some(o=>o.value==='USB Video')`))
  await A.ev(`const s=$$('.mv-dev select').at(-1); s.value='USB Video'; s.dispatchEvent(new Event('change')); return 1`)
  ok('okno pokazuje multiview na żywo', await A.until(`return $$('.mv-view video').at(-1)?.videoWidth===1280`)); await wait(300)
  await A.ev(`$$('.mv-cell')[5].click(); await w(300); return 1`); await A.shot('multiview-okno.png')
  const saved = await A.ev(`return JSON.parse(JSON.stringify(window.rzutnik.settings.multiviewTiles))`), box6 = saved?.['DJI RS4-TEST']
  ok('kliknięcie zapisuje okienko kamery', box6?.x === 0.25 && box6?.y === 0.25 && box6?.s === 0.25, JSON.stringify(saved))
  await A.ev(`$$('.mv .modal-head .iconbtn').at(-1).click(); await w(100); document.querySelector('.cams-phone-box .iconbtn').click(); return 1`)
  ok('bez oglądających przejściówka się wyłącza', await A.until(`return window.__mv.open===0`, 6000))
  ok('telefon dostaje „Moja” i „Multi”', await T.until(`return $$('#src button:not(.hide)').map(b=>b.dataset.v).join()==='program,mine,multi,off'`), await T.ev(`return $$('#src button:not(.hide)').map(b=>b.innerText).join()`))
  fake.setProgram(2); await wait(400)
  const blue = c => c[2] > 150 && c[0] < 80 && c[1] < 90
  const color = async (test, ms = 8000) => { const end = Date.now() + ms; let c; do { c = await T.ev(COLOR); if (test(c)) break; await wait(200) } while (Date.now() < end); return c }
  await T.ev(`document.querySelector('#src [data-v=mine]').click(); return 1`)
  const mine = await color(blue)
  ok('„Moja”: kamera na żywo, choć na wizji jest inna', blue(mine) && await T.until(`return /poza wizją/.test(document.getElementById('badge').innerText)`), String(mine)); await T.shot('moja.png')
  await A.ev(`const u=window.rzutnikStream; u.setScene('countdown'); u.take(); return 1`); await wait(900)
  ok('„Moja” nie zmienia się po zmianie sceny', blue(await T.ev(COLOR)))
  await A.ev(`const u=window.rzutnikStream; u.setScene('camera'); u.take(); return 1`)
  fake.setProgram(1)
  const green = c => c[1] > 100 && c[0] < 90 && c[2] < 90
  ok('„Moja” na wizji: pełny obraz z ATEM', green(await color(green))); fake.setProgram(2)
  await T.ev(`document.querySelector('#src [data-v=multi]').click(); return 1`)
  const multi = await color(c => c[0] > 150 && c[1] > 60 && c[2] < 90)
  ok('„Multi”: wszystkie okienka, w większej rozdzielczości', multi[0] > 150 && await T.until(`return document.getElementById('vid').videoWidth>700`), multi + ', ' + await T.ev(`return document.getElementById('vid').videoWidth`)); await T.shot('multi.png')
  for (const [wd, h] of [[360, 640], [667, 375]]) { await T.size(wd, h, true); await wait(400); const bad = await fits(); ok(`układ z multiview ${wd}×${h}`, !bad && await T.ev(`return document.querySelector('header').scrollWidth<=document.querySelector('header').clientWidth`), bad); await T.shot('multi-' + wd + '.png') }
  await T.size(390, 844, true)
  ok('kamera transmisji to nadal nie przejściówka', !/USB Video/.test(await A.ev(`return window.rzutnikStream.studio.cameraLabel+window.rzutnik.settings.studioCamera`)))
  await T.ev(`document.querySelector('#src [data-v=program]').click(); return 1`)
  ok('telefon wraca na „Wizja” — przejściówka się wyłącza', await A.until(`return window.__mv.open===0`, 7000))
  await T.ev(`document.querySelector('#src [data-v=mine]').click(); return 1`)

  /* ---------- drugi telefon i brak bezpośredniego połączenia ---------- */
  await T.send('Page.navigate', { url: page + '&nortc' })
  ok('bez WebRTC: połączenie przez internet', await T.until(`return document.getElementById('st').className==='slow'`), await T.ev(`return document.getElementById('stt').innerText`))
  ok('bez WebRTC: podgląd zdjęciami', await T.until(`const i=document.getElementById('still'); return !i.classList.contains('hide')&&i.naturalWidth>100`, 14000), 'widok: ' + await T.ev(`return src`)); await T.shot('bez-webrtc.png')
  const cloud = await drag(0.9, 700)
  ok('bez WebRTC: joystick działa kanałem zapasowym i staje', cloud.late !== null && cloud.cloud > 2 && cloud.stop < 700, JSON.stringify(cloud))

  // zerwane połączenie w trakcie ruchu: komputer sam zatrzymuje kamerę
  await clear(); const [x, y, wd] = await box('#stick'); await touch('mousePressed', x + wd * 0.4, y); await wait(500)
  const cutAt = Date.now(); for (const s of wss.clients) s.terminate(); wss.close(); await wait(1800)
  const lastMove = (await got()).filter(g => g.t === 'speed' && g.y).at(-1)?.at
  ok('zerwane połączenie: kamera staje sama', lastMove && lastMove - cutAt < 1200, lastMove - cutAt + ' ms')
  ok('bez wyjątków w obu oknach', !errors.length, errors.join(' | '))
} catch (e) { ok('test dobiegł do końca', false, e.stack) }
console.log('Zrzuty: ' + dir)
await quit()
console.log(results.filter(Boolean).length + '/' + results.length + ' OK')
process.exit(results.every(Boolean) ? 0 : 1)
