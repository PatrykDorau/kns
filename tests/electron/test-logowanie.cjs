// Logowanie w przeglądarce (oauth.ts) bez Google: „przeglądarką” jest fetch. Po `npm run build`: node tests/electron/test-logowanie.cjs
const assert = require('node:assert/strict')
const { browserLogin, loginAgain, loginCancel, loginUrl } = require('../../dist-electron/main/oauth.js')
const wait = ms => new Promise(r => setTimeout(r, ms))
let opened = [], states = [], done = 0
const start = (over = {}) => { opened = []; states = []; done = 0; return browserLogin({ kind: 'google', url: p => 'https://example.test/?' + new URLSearchParams(p), open: u => opened.push(u), onState: s => states.push(s), onDone: () => done++, finish: async () => ({ title: 'Zalogowano', text: 'Konto <b>.' }), ...over }) }
const back = q => { const p = new URL(opened[0]).searchParams; return fetch(p.get('redirect') + '/?' + new URLSearchParams({ state: p.get('state'), ...q })) }
const T = {
  'udane: ładna strona, stan znika, aplikacja wraca na wierzch': async () => { const l = start(); await wait(80); const r = await back({ code: 'k' }), h = await r.text(); await l; assert.match(h, /<h1>Zalogowano/); assert.match(h, /data:image\/png/); assert.ok(!h.includes('Konto <b>')); assert.equal(states.at(-1).on, false); assert.equal(done, 1); assert.equal(loginUrl(), '') },
  'zamknięta karta: ta sama strona otwiera się ponownie i logowanie działa': async () => { const l = start(); await wait(80); assert.equal(loginAgain(), true); assert.equal(opened[1], opened[0]); await back({ code: 'k' }); await l },
  'odmowa: aplikacja czeka dalej, strona ma link do ponowienia': async () => { const l = start(); await wait(80); const h = await (await back({ error: 'access_denied' })).text(); assert.match(h, /Zaloguj jeszcze raz/); assert.equal(states.at(-1).denied, true); await back({ code: 'k' }); await l },
  'anulowanie': async () => { const l = start(); const c = assert.rejects(l, e => e.cancelled === true); await wait(80); loginCancel(); await c; assert.equal(states.at(-1).on, false); assert.equal(loginAgain(), false) },
  'nowe logowanie zastępuje poprzednie, okno zostaje': async () => { const a = start(), c = assert.rejects(a, /nowe logowanie/); await wait(50); const b = start(); await c; await wait(80); assert.equal(states.at(-1).on, true); await back({ code: 'k' }); await b },
  'obcy state jest odrzucany': async () => { const l = start(); await wait(80); const p = new URL(opened[0]).searchParams; assert.equal((await fetch(p.get('redirect') + '/?state=zly&code=k')).status, 404); await back({ code: 'k' }); await l },
  'błąd wymiany kodu: strona i aplikacja mówią o błędzie': async () => { const l = start({ finish: async () => { throw new Error('Brak sieci.') } }), c = assert.rejects(l, /Brak sieci/); await wait(80); assert.match(await (await back({ code: 'k' })).text(), /Logowanie się nie udało/); await c },
  'limit czasu': async () => { await assert.rejects(start({ limit: 60 }), /15 minut/) },
}
;(async () => { let ok = 0; for (const [n, f] of Object.entries(T)) try { await f(); ok++; console.log('ok   ' + n) } catch (e) { console.log('ŹLE  ' + n + ': ' + e.message) } console.log(ok + '/' + Object.keys(T).length); process.exit(ok === Object.keys(T).length ? 0 : 1) })()
