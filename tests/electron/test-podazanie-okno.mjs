// Podążanie za osobą w prawdziwej (ukrytej) aplikacji: prawdziwy model na narysowanej osobie, udawany ATEM, multiview i gimbal.
// Kamera jest policzona: osoba na obrazie przesuwa się zgodnie z ramkami prędkości wysłanymi do gimbala. Mierzy też procesor.
// Po npm run build: node tests/electron/test-podazanie-okno.mjs [folder na zrzuty]   (ok. minuty; na laptopie pokaże jego wyniki)
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { app, wait } from './aplikacja.mjs'
const { startFakeAtem } = createRequire(import.meta.url)('./fake-atem.cjs')

const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'kns-podaz-')); fs.mkdirSync(dir, { recursive: true })
const results = [], ok = (name, cond, extra = '') => { results.push(!!cond); console.log((cond ? 'OK   ' : 'BŁĄD ') + name + (extra !== '' ? ' — ' + extra : '')) }
const fake = await startFakeAtem(9910); let onAir = 1; setInterval(() => fake.setProgram(onAir), 1000).unref() // prawdziwy mikser odzywa się stale; po 5 s ciszy aplikacja łączy się od nowa
const profile = path.join(dir, 'profil-' + Date.now()), a = await app({ profile, port: 9391, w: 1500, h: 1000 })
// czas procesora wszystkich procesów tej aplikacji (s)
const cpu = () => +spawnSync('powershell', ['-NoProfile', '-Command', `$p=${a.proc.pid}; $all=Get-CimInstance Win32_Process -Filter "Name='electron.exe'"; ($all | Where-Object { $_.ProcessId -eq $p -or $_.ParentProcessId -eq $p } | ForEach-Object { ($_.KernelModeTime + $_.UserModeTime) / 1e7 } | Measure-Object -Sum).Sum.ToString([Globalization.CultureInfo]::InvariantCulture)`], { encoding: 'utf8' }).stdout.trim()
const load = async ms => { const c = cpu(), t = Date.now(); await wait(ms); return Math.round((cpu() - c) / (Date.now() - t) * 1e5) } // % jednego rdzenia
try {
  await wait(1200)
  await a.ev(`setInterval(()=>{$$('button').find(b=>b.innerText.trim()==='Później')?.click()},200);
    const crc=(b,n,c,p)=>{for(let i=0;i<n;i++){c^=b[i];for(let k=0;k<8;k++)c=c&1?(c>>>1)^p:c>>>1}return c};
    const build=(set,id,data,seq=0,attr=0)=>{const len=13+data.length,f=new Uint8Array(len);f[0]=0x55;f[1]=len;f[2]=4;f[3]=crc(f,3,0x77,0x8c);f[4]=4;f[5]=2;f[6]=seq&255;f[7]=seq>>8;f[8]=attr;f[9]=set;f[10]=id;f.set(data,11);const c=crc(f,len-2,0x3692,0x8408);f[len-2]=c&255;f[len-1]=c>>8;return f};
    let heard=null; const say=f=>setTimeout(()=>heard&&heard({target:{value:new DataView(f.buffer)}}),2), le=v=>{v=Math.round(v)&0xffff;return [v&255,v>>8]};
    const W=window.__w={yaw:0,pitch:0,vy:0,vp:0,x:0,who:0,hide:false,frames:0,moves:0,last:0,flag:-1}; // świat: kamera 30° w poziomie, osoba na kącie x
    const wr={async writeValueWithoutResponse(b){const d=new DataView(b.buffer,b.byteOffset+11); if(b[9]===4&&b[10]===0x0c){W.vy=d.getInt16(0,true)/10;W.vp=d.getInt16(4,true)/10;W.flag=b[17];W.frames++;if(W.vy||W.vp){W.moves++;W.last=Date.now()}} else if(b[8]&0x40) say(build(b[9],b[10],[0],b[6]|b[7]<<8,0x80))}};
    setInterval(()=>say(build(4,5,[...le(1800-W.pitch*10),...le(0),...le(W.yaw*10)])),1000);
    const no={addEventListener(_,f){heard=f},removeEventListener(){},async startNotifications(){}};
    Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async()=>({name:'DJI RS4-TEST',addEventListener(){},gatt:{disconnect(){},async connect(){return{async getPrimaryService(){return{async getCharacteristic(i){return i===0xfff5?wr:no}}}}}}})},configurable:true});
    // osoba: głowa, włosy, koszula, ręce, spodnie, buty
    const man=(x,cx,top,h,shirt)=>{const u=h/8,e=(X,Y,a,b,c)=>{x.fillStyle=c;x.beginPath();x.ellipse(cx+X*u,top+Y*u,a*u,b*u,0,0,7);x.fill()},r=(X,Y,w,k,c,q=.2)=>{x.fillStyle=c;x.beginPath();x.roundRect(cx+X*u,top+Y*u,w*u,k*u,q*u);x.fill()};
      r(-.75,4,.7,3.6,'#27304a');r(.05,4,.7,3.6,'#222a42');r(-.85,7.5,.85,.4,'#15110f');r(.05,7.5,.85,.4,'#15110f');r(-.22,.95,.44,.6,'#c98f6c');
      r(-1,1.35,2,2.9,shirt,.5);r(-1.4,1.5,.5,2.3,shirt,.25);r(.9,1.5,.5,2.3,shirt,.25);e(-1.15,3.95,.2,.28,'#d9a07c');e(1.15,3.95,.2,.28,'#d9a07c');
      e(0,.62,.44,.58,'#dba580');e(0,.33,.47,.37,'#3a2618');r(-.44,.3,.88,.18,'#3a2618',.1);e(-.16,.62,.06,.04,'#222');e(.16,.62,.06,.04,'#222');r(-.14,.88,.28,.05,'#8d4a3c',.02)};
    const cam=(x,w,h)=>{const G=x.createLinearGradient(0,0,0,h);G.addColorStop(0,'#6d6257');G.addColorStop(1,'#8d8071');x.fillStyle=G;x.fillRect(0,0,w,h);const at=d=>w*(.5+(d-W.yaw)/30);x.fillStyle='#4b3a2c';x.fillRect(0,h*.86,w,h);x.fillStyle='#b9ac98';for(let d=-90;d<90;d+=12)x.fillRect(at(d),h*.05,w*.02,h*.6);
      if(!W.hide)man(x,at(W.x),h*(.2+W.pitch/16.9),h*.68,W.who?'#2f9e58':'#c8322e');man(x,at(-11),h*(.2+W.pitch/16.9),h*.68,'#e8e4da')};
    const mk=(w,h,draw)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');draw(x,w,h);setInterval(()=>draw(x,w,h),33);return c};
    let t=performance.now(); const old=[]; setInterval(()=>{const n=performance.now(),d=(n-t)/1000;t=n;W.yaw+=W.vy*d;W.pitch+=W.vp*d},10);
    const pgm=mk(1920,1080,(x,w,h)=>{if(W.other){x.fillStyle='#103a6b';x.fillRect(0,0,w,h);man(x,w*.6,h*.2,h*.7,'#c8322e')}else cam(x,w,h)});
    const mv=mk(1920,1080,(x,w,h)=>{x.fillStyle='#000';x.fillRect(0,0,w,h);x.save();x.translate(480,540);x.beginPath();x.rect(0,0,480,270);x.clip();cam(x,480,270);x.restore()});
    window.__gum=[]; const all=await navigator.mediaDevices.enumerateDevices(), real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async o=>{const id=o.video?.deviceId?.exact; if(!o.video)return real(o); window.__gum.push(id); return (id==='mv'?mv:pgm).captureStream(30)};
    navigator.mediaDevices.enumerateDevices=async()=>[...all.filter(d=>d.kind!=='videoinput'),{kind:'videoinput',deviceId:'atem',label:'Blackmagic Design'},{kind:'videoinput',deviceId:'mv',label:'Przejściówka'}];
    Object.assign(s.settings,{gimbalNames:{'DJI RS4-TEST':'Kamera 1'},gimbalAtem:{'DJI RS4-TEST':1},multiviewDevice:'Przejściówka',multiviewTiles:{'DJI RS4-TEST':{x:.25,y:.5,s:.25}},gimbalRemote:false,streamEngine:'studio',deskLayout:'cols'});
    s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.role.value='stream'; await s.api.atemConnect('127.0.0.1'); return 1`)
  await wait(2500)
  await a.ev(`await u.setCamera(''); await u.setCamera('atem'); u.setScene('camera'); u.take(); $$('.gchip')[0].click(); return 1`)
  ok('gimbal połączony, jest przycisk „Podążaj za osobą”', await a.until(`return !!document.querySelector('.cams-follow:not(:disabled)')`)); await wait(1000)
  const idle = await load(6000)
  await a.ev(`document.querySelector('.cams-follow').click(); return 1`); const t0 = Date.now()
  const two = await a.until(`return $$('.flw-box').length===2`, 12000)
  ok('model widzi obie osoby na obrazie', two, await a.ev(`return $$('.flw-box').length+' ramek po '+${Date.now() - t0}+' ms, '+(document.querySelector('.flw-text')?.title||'')+' '+document.querySelector('.flw-text')?.innerText`)); await a.shot(path.join(dir, 'wybor.png'))
  ok('ramki są na podglądzie po lewej, bez drugiego obrazu w panelu', await a.ev(`return $$('.mon.pvw .flw-box').length===2&&!$$('.flw-view,.mon.pgm .flw-box').length`))
  await a.ev(`u.setScene('projector'); return 1`); ok('na podglądzie inna scena: ramki na wizji', await a.until(`return $$('.mon.pgm .flw-box').length>0&&!$$('.mon.pvw .flw-box').length`, 3000)); await a.ev(`u.setScene('camera'); return 1`); await wait(700)
  const pick = await load(6000)
  const person = `{const l=document.querySelector('.flw-layer'),r=l.getBoundingClientRect();(document.elementsFromPoint(r.left+r.width*(.5+(__w.x-__w.yaw)/30),r.top+r.height*.5).find(e=>l.contains(e))||l).dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*(.5+(__w.x-__w.yaw)/30),clientY:r.top+r.height*.5}))}`
  const right = `[...$$('.flw-box')].sort((p,q)=>parseFloat(q.style.left)-parseFloat(p.style.left))[0]`, off = `return +(((__w.x-__w.yaw)/30).toFixed(3))`
  ok('samo wybieranie nie rusza gimbalem', await a.ev(`return __w.frames===0`))
  await a.ev(`__w.x=9; await w(900); ${right}.click(); return 1`)
  ok('po kliknięciu jest zaznaczenie i przycisk zatrzymania', await a.until(`return !!document.querySelector('.flw-box.mine')&&!!document.querySelector('.flw-stop')`, 2000)); await a.shot(path.join(dir, 'podazanie.png'))
  await a.ev(`document.querySelector('.flw-close').click(); return 1`); await wait(4500)
  ok('schowany obraz: podąża dalej, a w nagłówku jest „Zatrzymaj podążanie”', await a.ev(`return !document.querySelector('.flw')&&document.querySelector('.cams-follow').innerText.includes('Zatrzymaj')`)); await a.shot(path.join(dir, 'schowane.png'))
  const parked = await a.ev(`return __w.vy===0`); await a.ev(`document.querySelector('.cams-follow').click(); await w(300); document.querySelector('.cams-follow').click(); await w(900); ${right}.click(); await w(1200); return 1`)
  ok('kamera dojeżdża do osoby z boku i staje', Math.abs(await a.ev(off)) < 0.09 && parked, await a.ev(off))
  await a.ev(`let d=0; clearInterval(window.__go); __w.max=0; window.__go=setInterval(()=>{d+=.03;__w.x=9+9*Math.sin(d*.6);__w.max=Math.max(__w.max,Math.abs(__w.x-__w.yaw)/30)},30); return 1`)
  const run = await load(9000)
  ok('osoba chodzi — zostaje w kadrze', await a.ev(`return !!document.querySelector('.flw-stop')&&__w.max<.35`), 'najdalej od środka ' + Math.round(await a.ev(`return __w.max*100`)) + '% kadru; ' + await a.ev(`return document.querySelector('.flw-text').title`))
  await a.ev(`document.querySelector('.flw-close').click(); return 1`); const hidden = await load(6000)
  const held = `const b=document.querySelector('.cams-follow').innerText.includes('Zatrzymaj'); return [b,(document.querySelector('.cams-head .cams-state')?.innerText||'')+' '+(__w.x-__w.yaw).toFixed(1)+'°, kamera '+__w.yaw.toFixed(1)+'°']`, h1 = await a.ev(held); ok('schowany obraz, osoba chodzi: nadal podąża', h1[0], h1[1])
  await a.ev(`clearInterval(window.__go); return 1`); await wait(2000); const still = await load(5000), h2 = await a.ev(held); ok('schowany obraz, osoba stoi: nadal podąża', h2[0], h2[1])
  await a.ev(`__w.x=__w.yaw; for(let i=0;i<3&&!document.querySelector('.flw-layer');i++){document.querySelector('.cams-follow').click(); await w(300)} return 1`)
  await a.until(`__w.x=__w.yaw+Math.sin(Date.now()/300); return !!document.querySelector('.flw-layer')`, 5000); await wait(600); await a.ev(`${person}; await w(1500); return 1`)
  ok('test wskazał czerwoną osobę', Math.abs(await a.ev(off)) < 0.15 && await a.until(`return !!document.querySelector('.flw-box.mine')`, 2000), await a.ev(off))
  /* zmiana wizji: staje; „Wznów” — ten sam człowiek z multiview */
  fake.setProgram(onAir = 2); await a.ev(`__w.other=true; return 1`); await wait(700)
  ok('zmiana wizji zatrzymuje kamerę', await a.ev(`return !document.querySelector('.flw-stop')&&__w.vy===0&&__w.flag===0`), await a.ev(`return document.querySelector('.flw-text').innerText`))
  const m = await a.ev(`__w.x=__w.yaw+5; return __w.moves`); await wait(1000); ok('po zatrzymaniu nic samo nie rusza', await a.ev(`return __w.moves`) === m)
  await a.ev(`document.querySelector('.flw-go').click(); return 1`)
  ok('„Wznów” prowadzi tę samą osobę z multiview', await a.until(`return !!document.querySelector('.flw-box.mine')&&Math.abs(__w.x-__w.yaw)/30<.09`, 9000), await a.ev(`return document.querySelector('.flw-text').innerText+' '+(__w.x-__w.yaw).toFixed(1)+'°'`)); await a.shot(path.join(dir, 'multiview.png'))
  ok('kamera poza wizją: obraz w panelu', await a.ev(`return !!document.querySelector('.flw-view .flw-box')&&!$$('.mon .flw-box').length`))
  fake.setProgram(onAir = 1); await a.ev(`__w.other=false; return 1`); await wait(700); ok('wejście na wizję też zatrzymuje', await a.ev(`return !document.querySelector('.flw-stop')&&__w.vy===0`))
  await a.ev(`document.querySelector('.flw-go').click(); return 1`); ok('„Wznów” na wizji', await a.until(`return !!document.querySelector('.flw-box.mine')`, 6000), await a.ev(`return document.querySelector('.flw-text').innerText+' '+$$('.flw-box').length+' ramek, '+(__w.x-__w.yaw).toFixed(1)+'°, procesor '+u.sys.cpu`))
  /* zniknięcie osoby, choć druga wciąż stoi w kadrze */
  await a.ev(`__w.hide=true; return 1`); ok('osoba znika — kamera staje i nie bierze drugiej', await a.until(`return /nie widzę już/.test(document.querySelector('.flw-text').innerText)`, 6000) && await a.ev(`return __w.vy===0&&!document.querySelector('.flw-box.mine')`))
  await a.ev(`__w.hide=false; return 1`); await wait(900); await a.ev(`__w.x=__w.yaw+2; await w(200); ${person}; return 1`)
  ok('klik w samą osobę zaczyna podążanie', await a.until(`return !!document.querySelector('.flw-stop')`, 2500), await a.ev(`return document.querySelector('.flw-text').innerText`)); await wait(400)
  const st = await a.ev(`const r=document.querySelector('.gstick').getBoundingClientRect(); return [r.x+r.width*.2,r.y+r.height/2,!!document.querySelector('.flw-stop')]`)
  const mouse = (type, x) => a.send('Input.dispatchMouseEvent', { type, x, y: st[1], button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  await mouse('mousePressed', st[0]); await wait(400); const hand = await a.ev(`return [__w.vy,!!document.querySelector('.flw-stop')]`); await mouse('mouseReleased', st[0])
  ok('joystick przejmuje kamerę', st[2] && hand[0] < 0 && !hand[1], hand[0] + '°/s')
  /* zajęty procesor: podstawione odczyty (bez prawdziwego obciążania) */
  await a.ev(`${person}; await w(700); window.__at=Date.now()+1e6; window.__cpu=v=>{__at+=2000;u.sys.cpu=v;u.sys.at=__at}; for(let i=0;i<6;i++){__cpu(88);await w(130)} return 1`)
  ok('procesor 88%: podąża wolniej i mówi dlaczego', await a.ev(`return !!document.querySelector('.flw-stop')&&/procesor jest zajęty/.test(document.querySelector('.flw-text').innerText)`), await a.ev(`return document.querySelector('.flw-text').innerText`))
  await a.ev(`for(let i=0;i<9;i++){__cpu(98);await w(130)} return 1`)
  ok('przeciążony procesor: kamera staje', await a.ev(`return !document.querySelector('.flw-stop')&&__w.vy===0`), await a.ev(`return document.querySelector('.flw-text').innerText`)); await a.shot(path.join(dir, 'procesor.png'))
  await a.ev(`document.querySelector('.flw-close').click(); return 1`)
  console.log(`     procesor (100% = jeden rdzeń, ${os.cpus()[0].model.trim()}): Stream z kamerą ${idle}%, wybieranie osoby ${pick}%, podążanie za idącą ${run}%, to samo ze schowanym obrazem ${hidden}%, osoba stoi ${still}%. Podążanie dokłada ${hidden - idle}% (idzie) i ${still - idle}% (stoi), czyli do ${((hidden - idle) / os.cpus().length).toFixed(1)}% całego procesora`)
  ok('brak błędów w konsoli', !a.errors.length, [...new Set(a.errors)].slice(0, 3).join(' || '))
} catch (e) { ok('przebieg próby', false, e.message); await a.shot(path.join(dir, 'blad.png')).catch(() => {}) }
await a.close(); await fake.close()
console.log(`${results.filter(Boolean).length}/${results.length} OK   ${dir}`); process.exit(results.every(Boolean) ? 0 : 1)
