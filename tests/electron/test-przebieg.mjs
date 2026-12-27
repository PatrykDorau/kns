// Przebieg nabożeństwa: skok do dowolnego punktu, osobne ustawienia kolejnych ogłoszeń, edycja w oknie, „tylko to nabożeństwo”,
// oraz „Więcej/Mniej” w stałym miejscu i wybór przekładu. Ukryta aplikacja na świeżym profilu, po `npm run build`:
// node tests/electron/test-przebieg.mjs [folder na zrzuty]
import { app, wait } from './aplikacja.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const out = process.argv[2]
const a = await app({ profile: fs.mkdtempSync(path.join(os.tmpdir(), 'kns-e2e-')), port: 9473, w: 1600, h: 900 })
let good = 0, all = 0
const ok = (n, v, info) => { all++; if (v) good++; console.log((v ? 'ok   ' : 'ŹLE  ') + n + (v ? '' : '  → ' + JSON.stringify(info ?? v))) }
const size = (width, height) => a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
const shot = async (name, w = 1600, h = 900) => {
  if (!out) return
  await size(w, h); await wait(700)
  await a.shot(path.join(out, name + '.png'))
  if (w !== 1600) { await size(1600, 900); await wait(400) }
}
const pick = `const sel=t=>$$('.re-right label.fld').find(l=>l.innerText.startsWith(t))?.querySelector('select,input');
  const set=async(t,v)=>{const e=sel(t); if(!e) throw new Error('brak pola '+t); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true})); await w(250)};`
const names = `$$('.run-chip').map(b=>b.innerText.replace(/\\s+/g,' '))`

try {
  await wait(1500)
  await a.ev(`const d=new Date().toLocaleDateString('sv'); s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.streamEngine='studio'; s.settings.deskLayout='cols'; s.settings.quickBar=false; s.settings.runBar=true;
    const pr=[['prowadzenie',0,'Rozpoczęcie'],['ogloszenia',3,''],['uwielbienie',13,'Pieśń x3'],['kazanie',33,''],['ogloszenia',73,'Zaproszenia'],['uwielbienie',78,'Pieśń x1']];
    s.services.value=[{id:'t1',date:d,time:'23:10',speaker:'Jan Testowy',sermonTitle:'Nadzieja',passage:'Rz 8,28',songs:[],files:[],program:pr.map((p,i)=>({key:'k'+i,category:p[0],offset:p[1],title:p[2],person:''}))}];
    s.role.value='stream'; await w(2500); const l=byText('Później'); if(l) l.click(); await w(400); return 1`)
  const chips = await a.ev(`return ${names}`)
  ok('widać wszystkie punkty naraz', chips.length === 8, chips)
  await shot('pulpit-1366', 1366, 768); await shot('pulpit-1920', 1920, 1080); await shot('pulpit-1600')
  await a.ev(`$$('.run-chip')[7].click(); await w(400); return 1`)
  ok('klik ustawia dowolny punkt, bez kolejności', await a.ev(`return $$('.run-chip')[7].classList.contains('rdy')`))

  /* okno edycji */
  await a.ev(`document.querySelector('.run-edit').click(); await w(500); $$('.re-main')[2].click(); await w(300); return 1`)
  const life = await a.ev(`const l0=s.settings.studioPresets.find(p=>p.kind==='life'); s.settings.studioPresets.push({...JSON.parse(JSON.stringify(l0)),id:'zycie3',name:'Życie 3',data:{...l0.data,bg:'szalwia'}}); await w(200); return s.settings.studioPresets.filter(p=>p.kind==='life').map(p=>[p.id,p.name])`)
  ok('są presety Życia kościoła', life.length >= 2, life)
  const [id1, id2] = [JSON.stringify(life[0][0]), JSON.stringify(life[1][0])]
  await a.ev(`${pick} await set('Scena','life'); await set('Wygląd planszy',${id1}); $$('.re-main')[5].click(); await w(300); await set('Scena','life'); await set('Wygląd planszy',${id2}); await set('W miejscu','pick'); return 1`)
  const [l1, l2] = await a.ev(`const x=s.settings.runCustom['*'].patch; return JSON.parse(JSON.stringify([x['ogloszenia#1'].look,x['ogloszenia#2'].look]))`)
  ok('pierwsze i drugie ogłoszenia mają osobne sceny', l1.preset === life[0][0] && l2.preset === life[1][0] && l2.ann === 'pick' && !l1.ann, [l1, l2])
  await wait(1700); await shot('edytor'); await shot('edytor-1366', 1366, 768)
  ok('obrazek punktu', await a.ev(`return (document.querySelector('.re-pic')?.src||'').length>2000`))
  await a.ev(`${pick} await set('Nazwa','Zaproszenia i kawa'); await set('Godzina','23:55'); return 1`)
  ok('nazwa i godzina zmienione na pasku', /Zaproszenia i kawa.*23:55/.test((await a.ev(`return ${names}`))[5]))
  await a.ev(`${pick} await set('Nazwa',''); return 1`)
  ok('wyczyszczona nazwa wraca z planu', !/Zaproszenia i kawa/.test((await a.ev(`return ${names}`))[5]))
  await a.ev(`await clk('Dodaj punkt'); await w(300); ${pick} await set('Nazwa','Chrzest'); return 1`)
  let n = await a.ev(`return ${names}`)
  ok('dodany punkt stoi za wybranym', n.length === 9 && /Chrzest/.test(n[6]), n)
  await a.ev(`document.querySelector('[aria-label="Przesuń wyżej"]').click(); await w(300); return 1`)
  n = await a.ev(`return ${names}`)
  ok('przesuwanie', /Chrzest/.test(n[5]), n)
  await a.ev(`const two=async q=>{document.querySelector(q).click(); await w(150); const n=$$('.run-chip').length; document.querySelector(q).click(); await w(300); return n}; const a=await two('[aria-label="Usuń punkt"]'); $$('.re-main')[1].click(); await w(200); const b=await two('[aria-label="Schowaj punkt"]'); window.__two=[a,b]; return 1`)
  ok('pierwszy klik tylko pyta', await a.ev(`return JSON.stringify(window.__two)==='[9,8]'`))
  ok('schowany znika z paska, a na liście zostaje wyszarzony', await a.ev(`return $$('.run-chip').length===7&&$$('.re-row').length===8&&$$('.re-row')[1].classList.contains('hid')`))
  if (process.argv[2]) await a.shot(process.argv[2] + '/schowany.png')
  await a.ev(`document.querySelector('.re-row.hid .re-go').click(); await w(300); return 1`)
  n = await a.ev(`return ${names}`)
  ok('schowany wraca na miejsce', n.length === 8 && n[1] === chips[1], n)
  await a.ev(`$$('.re-scope button')[1].click(); await w(300); $$('.re-main')[2].click(); await w(200); ${pick} await set('Scena','camera'); return 1`)
  ok('„Tylko to nabożeństwo” nie rusza wspólnego', await a.ev(`const c=s.settings.runCustom; return c.t1.patch['ogloszenia#1'].look.scene==='camera'&&c['*'].patch['ogloszenia#1'].look.scene==='life'`))
  await a.ev(`$$('.re-scope button')[0].click(); await w(300); byText('Wróć do wspólnego').click(); await w(400); return 1`)
  ok('powrót do wspólnego', await a.ev(`return !s.settings.runCustom.t1`))
  await a.ev(`document.querySelector('.re .iconbtn[aria-label=Zamknij]').click(); await w(300); $$('.run-chip')[5].click(); await w(500); return 1`)
  const seen = await a.ev(`return [st.preview.scene,st.program.scene,s.settings.presetOn?.life]`)
  ok('drugie ogłoszenia: ich plansza na podglądzie, wizja bez zmian', seen[0] === 'life' && seen[1] !== 'life' && seen[2] === life[1][0], seen)
  await a.ev(`$$('.run-chip')[2].click(); await w(500); return 1`)
  ok('pierwsze ogłoszenia: ich plansza', await a.ev(`return s.settings.presetOn.life===${id1}`))
  await shot('po-kliku')

  /* „Więcej / Mniej” */
  const box = `const q=document.querySelector('.ovl-more').getBoundingClientRect(); return [Math.round(q.left),Math.round(q.top),Math.round(q.width)].join()`
  const b1 = await a.ev(box)
  await a.ev(`document.querySelector('.ovl-more').click(); await w(400); return 1`)
  const b2 = await a.ev(box)
  ok('„Więcej/Mniej” nie zmienia miejsca', b1 === b2, [b1, b2])
  await shot('nakladki-1366', 1366, 768)

  /* sceny */
  const strip = "$$('.desk-scenes .sc .sc-name').map(b=>b.innerText)", key = "const g=t=>$$('.scm-list li').find(l=>l.querySelector('.scm-name b').innerText===t);"
  await a.ev(`document.querySelector('[aria-label="Sceny: dodaj i ułóż"]').click(); await w(400); ${key} [...g('Odpowiedź').querySelectorAll('button')].at(-1).click(); await w(500); return 1`)
  ok('ukryta scena „Na podgląd” zostaje na pasku', (await a.ev(`return ${strip}`)).at(-1) === 'Odpowiedź')
  await a.ev(`$$('.desk-scenes .sc')[0].click(); await w(400); document.querySelector('[aria-label="Sceny: dodaj i ułóż"]').click(); await w(400); return 1`)
  ok('po wyborze innej sceny nie znika, przełącznik włączony', await a.ev(`${key} return ${strip}.includes('Odpowiedź')&&g('Odpowiedź').querySelector('input').checked`))
  await a.ev(`const i=document.querySelector('.scm-new input'); i.value='Moja scena'; i.dispatchEvent(new Event('input',{bubbles:true})); await w(100); document.querySelector('.scm-new button').click(); await w(400); return 1`)
  ok('nowa scena: na liście i na pasku, zaznaczona', await a.ev(`${key} return !!g('Moja scena')&&$$('.desk-scenes .sc.on .sc-name')[0]?.innerText==='Moja scena'`), await a.ev(`return ${strip}`))
  await a.ev(`${key} g('Moja scena').querySelector('[title="Wcześniej"]').click(); await w(300); return 1`)
  ok('kolejność na pasku jak w oknie', await a.ev(`return ${strip}.join()===$$('.scm-list li:not(.off) .scm-name b').map(b=>b.innerText).join()`))
  await a.ev(`${key} g('Moja scena').querySelector('input.sw').click(); await w(300); return 1`)
  ok('ukrycie sceny z podglądu działa od razu', !(await a.ev(`return ${strip}`)).includes('Moja scena'))
  await a.ev(`${key} g('Moja scena').querySelector('input.sw').click(); await w(300); document.querySelector('.scm [aria-label=Zamknij]').click(); st.preview.lowerThird=true; await w(500); return 1`)
  ok('zmiana na podglądzie: „Zapisz w scenie”', await a.ev(`return !!byText('Zapisz w scenie')`))
  await a.ev(`byText('Zapisz w scenie').click(); await w(400); return 1`)
  ok('zapisane w scenie', await a.ev(`return !byText('Zapisz w scenie')&&s.settings.myScenes.at(-1).data.lowerThird===true`))
  const dark = `return $$('.sc-thumb canvas').map(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let m=0; for(let i=0;i<d.length;i+=4) m=Math.max(m,d[i],d[i+1],d[i+2]); return m})`
  await size(1366, 768); await wait(1500)
  const px = await a.ev(dark)
  ok('miniatury nie są czarne po zmianie rozmiaru okna', px.every(v => v > 20), px)
  await shot('sceny-1366', 1366, 768)

  /* przekład Biblii */
  await a.ev(`s.role.value='display'; await w(1500); return 1`)
  const bib = await a.ev(`s.bibleOpen.value=true; await w(1500); const l=document.querySelector('.bs select'); return l&&[...l.options].map(o=>o.text)`)
  ok('wybór przekładu', bib?.length >= 2 && /SNP/.test(bib.at(-1)), bib)
  await shot('biblia')
  await a.ev(`const l=document.querySelector('.bs select'); l.value='+'; l.dispatchEvent(new Event('change',{bubbles:true})); await w(400); return 1`)
  ok('okno dodawania przekładu', await a.ev(`return !!document.querySelector('.bs-box')`))
  await shot('przeklad')
  ok('bez błędów w konsoli', !a.errors.length, a.errors.slice(0, 5))
} catch (e) { ok('test dobiegł do końca', false, e.message); await shot('blad') } finally { await a.close() }
console.log(good + '/' + all)
process.exit(good === all ? 0 : 1)
