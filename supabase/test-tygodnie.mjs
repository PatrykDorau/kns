// Test: tygodnie tematyczne i moduł „Grupki” (tygodnie.sql). node supabase/test-tygodnie.mjs
import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'
import { ALL_SQL, allSql } from './migracje.mjs'

const db = new PGlite()
await setupDb(db, allSql(), ['admin@kns.pl'])
assert.ok(ALL_SQL.includes('tygodnie.sql'))
await db.exec(fs.readFileSync(new URL('./tygodnie.sql', import.meta.url), 'utf8')) // drugi raz — bez błędów
const user = async (email, roles, status = 'active') => {
  const u = await addUser(db, email, email)
  await db.query(`update people set status = $3, roles = $2, name = $4 where email = $1`, [email, roles, status, email.split('@')[0]])
  return [createFakeClient(db, u), u.id]
}
const [M, mId] = await user('ania@kns.pl', ['czlonek']), [B, bId] = await user('bartek@kns.pl', ['czlonek']), [A, aId] = await user('szef@kns.pl', ['admin']), [P] = await user('nowy@kns.pl', [], 'pending')
const G = createFakeClient(db, null)
const ok = r => { assert.equal(r.error, null, r.error?.message); return r.data }
const err = (r, re) => assert.match(r.error?.message || '', re)
const inbox = async id => (await db.query(`select title, body, url from inbox where person = $1 order by id`, [id])).rows
const today = (await db.query(`select theme_today()::text d`)).rows[0].d
const day = n => { const d = new Date(today + 'T12:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const V = { title: 'Tydzień postu i modlitwy', about: 'Razem', starts: day(-1), ends: day(5), days: { [day(0)]: 'Rodziny', [day(40)]: 'poza', zle: 'x' }, acts: ['Modlitwa', 'Post', 'modlitwa', ' '], hours: true, hfrom: 6, hto: 9 }
const save = (c, o = {}, id = null, notify = false) => c.rpc('theme_save', { tid: id, v: { ...V, ...o }, notify })
const board = async c => ok(await c.rpc('theme_board'))

// kto może
err(await save(M), /organizator/)
for (const c of [G, P]) { assert.ok((await c.rpc('theme_board')).error); assert.ok((await save(c)).error) }
err(await save(A, { title: 'x' }), /temat/); err(await save(A, { ends: day(-3) }), /po pierwszym/); err(await save(A, { ends: day(80) }), /dwa miesiące/)
err(await save(A, { acts: [], hours: false }), /zapisać/); err(await save(A, { hfrom: 10 }), /późniejsza/)
const id = ok(await save(A, {}, null, true))
let t = (await board(M)).list[0]
assert.deepEqual(t.acts, ['Modlitwa', 'Post']); assert.deepEqual(t.days, { [day(0)]: 'Rodziny' })
assert.equal((await board(M)).can, false); assert.equal((await board(A)).can, true)
// powiadomienie dostali członkowie, nie autor ani oczekujący
assert.equal((await inbox(mId)).filter(x => x.url === './tygodnie').length, 1); assert.equal((await inbox(aId)).filter(x => x.url === './tygodnie').length, 0)

// zapisy imienne: kilka dni naraz, minione pomijane, godziny tylko z zakresu
const sign = (c, ds, sl, on = true) => c.rpc('theme_sign', { tid: id, ds, sl, joining: on })
assert.equal(ok(await sign(M, [day(-1), day(0), day(1), day(9)], 'Post')), 2)
assert.equal(ok(await sign(M, [day(0)], 'Post')), 0)
ok(await sign(B, [day(0)], 'Post')); ok(await sign(B, [day(0)], 'h06'))
assert.equal(ok(await sign(B, [day(0)], 'h09')), 0); assert.equal(ok(await sign(B, [day(0)], 'Taniec')), 0)
err(await sign(M, [day(-1)], 'Post'), /minął/)
t = (await board(M)).list[0]
assert.deepEqual(t.signups.filter(s => s.day === day(0) && s.slot === 'Post').map(s => [s.name, s.mine]), [['ania', true], ['bartek', false]])
ok(await sign(M, [day(0)], 'Post', false))
assert.equal((await board(M)).list[0].signups.filter(s => s.mine).length, 1)
// skrócenie: zapis spoza planu znika z widoku, po przywróceniu wraca
ok(await save(A, { ends: day(0), hours: false }, id)); assert.equal((await board(M)).list[0].signups.length, 1)
ok(await save(A, {}, id)); assert.equal((await board(M)).list[0].signups.length, 3)

// intencje
const add = (c, o) => c.rpc('theme_intention_add', { tid: id, d: null, t: 'O zdrowie', hide: false, as_org: false, ...o })
const i1 = ok(await add(M, { hide: true, as_org: true })), i2 = ok(await add(A, { t: 'O miasto', d: day(1), as_org: true }))
err(await add(M, { t: 'a' }), /intencję/); err(await add(M, { d: day(30) }), /nie ma w planie/)
t = (await board(B)).list[0]
assert.deepEqual(t.intentions.map(i => [i.text, i.name, i.org, i.mine]), [['O miasto', 'szef', true, false], ['O zdrowie', '', false, false]])
err(await B.rpc('theme_intention_delete', { iid: i1 }), /autor/)
ok(await M.rpc('theme_intention_delete', { iid: i1 })); err(await M.rpc('theme_intention_delete', { iid: i2 }), /autor/)
err(await M.rpc('theme_delete', { tid: id }), /uprawnień/)
// moduł wyłączony: członek nie ma dostępu, powiadomienie nie powstaje
await db.query(`insert into site_settings (key, value) values ('moduly', '{"off":["tygodnie","grupki"]}') on conflict (key) do update set value = excluded.value`)
err(await M.rpc('theme_board'), /dostępu/); assert.deepEqual(ok(await M.rpc('kns_groups_load')), [])
await db.query(`delete from site_settings where key = 'moduly'`)
ok(await A.rpc('theme_delete', { tid: id })); assert.deepEqual((await board(M)).list, [])
for (const tb of ['theme_times', 'theme_signups', 'theme_intentions']) assert.ok((await M.from(tb).select('*')).error, tb)

// grupki: opis, link tylko dla uczestników, administrator wskazuje prowadzącego, wiadomość
const gr = (c, o = {}) => c.rpc('kns_group_save', { gid: '', nm: 'Wilda', ar: 'pz:Wilda', pl: '', dy: 'wtorek', tm: '19:00', ldrs: null, ab: 'Młode małżeństwa', ln: 'https://chat.whatsapp.com/abc', ...o })
err(await gr(M, { ln: 'javascript:alert(1)' }), /https/)
const g = ok(await gr(A, { ldrs: [mId] }))
let L = ok(await M.rpc('kns_groups_load'))[0]
assert.deepEqual([L.lead, L.mine, L.about, L.link], [true, true, 'Młode małżeństwa', 'https://chat.whatsapp.com/abc'])
assert.equal((await db.query(`select grupa from people where id = $1`, [aId])).rows[0].grupa, '')
assert.equal(ok(await B.rpc('kns_groups_load'))[0].link, '')
err(await M.rpc('kns_group_message', { gid: g, t: 'Hej' }), /nikogo poza/)
ok(await B.rpc('kns_group_join', { gid: g, joining: true })); assert.equal(ok(await B.rpc('kns_groups_load'))[0].link, 'https://chat.whatsapp.com/abc')
err(await B.rpc('kns_group_message', { gid: g, t: 'Hej' }), /prowadzący/)
assert.equal(ok(await M.rpc('kns_group_message', { gid: g, t: 'W tym tygodniu o 18' })), 1)
assert.ok((await inbox(bId)).some(x => x.title === 'Grupka Wilda' && x.url === './grupki'))
// stara wersja strony (bez opisu i linku) nic nie kasuje; współprowadzący bez innej grupki zostaje uczestnikiem
const { error } = await M.rpc('kns_group_save', { gid: g, nm: 'Wilda 2', ar: 'pz:Wilda', pl: '', dy: '', tm: '', ldrs: [mId, bId] }); assert.equal(error, null)
L = ok(await B.rpc('kns_groups_load'))[0]
assert.deepEqual([L.name, L.lead, L.mine, L.about, L.members.length], ['Wilda 2', true, true, 'Młode małżeństwa', 2])
console.log('tygodnie: OK')
