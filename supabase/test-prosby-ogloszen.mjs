// Test: prośby o ogłoszenie (prosby-ogloszen.sql) i konta z hasłem (haslo.sql) — dodanie, powiadomienie organizatorów
// i prowadzącego z programu, lista, odhaczanie (kto), usuwanie; konto z hasłem w „people” dopiero po potwierdzeniu adresu.
// node supabase/test-prosby-ogloszen.mjs
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'

const db = new PGlite()
const files = ['schema.sql', 'kalendarz.sql', 'powiadomienia.sql', 'zatwierdzanie.sql', 'profil.sql', 'sluzby.sql', 'skrzynka.sql', 'posluchaj.sql', 'role-moduly.sql', 'haslo.sql', 'prosby-ogloszen.sql', 'prosby-ogloszen.sql']
await setupDb(db, files.map(n => fs.readFileSync(new URL('./' + n, import.meta.url), 'utf8')).join('\n'), ['admin@kns.pl'])
const user = async (email, name, roles) => {
  const u = await addUser(db, email, name)
  await db.query(`update people set status = 'active', name = $2, roles = $3 where email = $1`, [email, name, roles])
  return [u, createFakeClient(db, u)]
}
const [, O] = await user('org@kns.pl', 'Ola Organizator', ['czlonek', 'organizator'])
const [, H] = await user('jan@kns.pl', 'Jan Prowadzący', ['czlonek', 'prowadzacy'])
const [, M] = await user('marek@kns.pl', 'Marek', ['czlonek'])
const [, E] = await user('ed@kns.pl', 'Edyta', ['czlonek', 'admin'])
const ok = r => { assert.equal(r.error, null, r.error?.message); return r.data }
const err = (r, re) => assert.match(r.error?.message || '', re)
const box = async email => (await db.query(`select i.* from inbox i join people p on p.id = i.person where p.email = $1`, [email])).rows
const d = (await db.query(`select (current_date + 4)::text d`)).rows[0].d
await db.query(`insert into services (id, date, data) values ('s1', $1, $2)`, [d, JSON.stringify({ id: 's1', date: d, program: [{ category: 'prowadzenie', person: 'Jan Prowadzący' }] })])

// domyślnie prowadzący = role „prowadzacy” i „organizator” (Administracja → Moduły)
assert.deepEqual((await db.query(`select value->'ranks'->'stage' s from site_settings where key = 'moduly'`)).rows[0].s, ['prowadzacy', 'organizator'])
assert.equal(ok(await H.rpc('is_stage_host', {})), true)
assert.equal(ok(await O.rpc('is_stage_host', {})), true)
assert.equal(ok(await M.rpc('is_stage_host', {})), false)
assert.equal(ok(await E.rpc('is_stage_host', {})), true, 'administrator')

err(await M.rpc('stage_req_add', { d, t: ' ' }), /Wpisz/)
err(await M.rpc('stage_req_add', { d: '2020-01-01', t: 'Stare' }), /Wybierz/)
// prośba członka: czeka na zatwierdzenie, prowadzący powiadomieni
const id = ok(await M.rpc('stage_req_add', { d, t: 'Szlachetna Paczka — dary do 10.12' }))
assert.equal((await box('org@kns.pl')).length, 1, 'organizator powiadomiony')
assert.equal((await box('jan@kns.pl')).length, 1, 'prowadzący powiadomiony')
assert.equal((await box('ed@kns.pl')).length, 1, 'administrator powiadomiony')
assert.match((await box('org@kns.pl'))[0].title, /Do zatwierdzenia/)
assert.equal((await box('org@kns.pl'))[0].url, './do-ogloszenia')
let mine = ok(await M.rpc('stage_req_list', {}))
assert.equal(mine.host, false); assert.equal(mine.list.length, 1); assert.equal(mine.list[0].status, 'pending')
// członek nie zatwierdza ani nie odhacza
err(await M.rpc('stage_req_review', { rid: id, ok: true }), /zatwierdza/)
err(await M.rpc('stage_req_mark', { rid: id, on_: true }), /prowadzący/)
// prowadzący: odhaczyć można dopiero zatwierdzoną; zatwierdza z poprawką treści
err(await H.rpc('stage_req_mark', { rid: id, on_: true }), /zatwierdź/)
ok(await H.rpc('stage_req_review', { rid: id, ok: true, t: 'Szlachetna Paczka — dary do 10 grudnia, u Ani' }))
assert.match((await box('marek@kns.pl'))[0].title, /przyjęta/)
const l = ok(await H.rpc('stage_req_list', {}))
assert.equal(l.host, true); assert.equal(l.list[0].status, 'approved'); assert.equal(l.list[0].text, 'Szlachetna Paczka — dary do 10 grudnia, u Ani')
assert.equal(l.list[0].author, 'Marek'); assert.equal(l.list[0].canDelete, true)
ok(await H.rpc('stage_req_mark', { rid: id, on_: true }))
const l2 = ok(await M.rpc('stage_req_list', {}))
assert.equal(l2.list[0].done, true); assert.equal(l2.list[0].doneBy, 'Jan Prowadzący')
// prośba innego członka niewidoczna dla Marka
const [, K] = await user('kasia@kns.pl', 'Kasia', ['czlonek'])
const id2 = ok(await K.rpc('stage_req_add', { d, t: 'Kiermasz' }))
assert.equal(ok(await M.rpc('stage_req_list', {})).list.length, 1)
ok(await O.rpc('stage_req_review', { rid: id2, ok: false }))
assert.match((await box('kasia@kns.pl'))[0].title, /odrzucona/)
err(await M.rpc('stage_req_delete', { rid: id2 }), /autor/)
// prowadzący dodaje od razu zatwierdzone, także z ogłoszenia w aplikacji
await db.query(`insert into announcements (id, audience, data) values ('a1', 'members', '{"title":"Chrzest wodny — zapisy"}'), ('a2', 'council', '{"title":"Rada"}')`)
const id3 = ok(await H.rpc('stage_req_add', { d, t: '', ann: 'a1' }))
const r3 = ok(await H.rpc('stage_req_list', {})).list.find(r => r.id === id3)
assert.equal(r3.status, 'approved'); assert.equal(r3.text, 'Chrzest wodny — zapisy'); assert.equal(r3.annId, 'a1')
err(await H.rpc('stage_req_add', { d, t: '', ann: 'a1' }), /już na liście/)
err(await H.rpc('stage_req_add', { d, t: '', ann: 'a2' }), /Nie ma takiego/)
// dostęp imienny (module_people) i wyłączenie ograniczeń ról
await db.query(`insert into module_people (module, person) select 'stage', id from people where email = 'marek@kns.pl'`)
assert.equal(ok(await M.rpc('is_stage_host', {})), true, 'imiennie')
await db.query(`delete from module_people`)
await db.query(`update site_settings set value = value || '{"off":["stage"]}' where key = 'moduly'`)
assert.equal(ok(await H.rpc('is_stage_host', {})), false, 'moduł wyłączony')
assert.equal(ok(await E.rpc('is_stage_host', {})), true, 'administrator i tak')
await db.query(`update site_settings set value = value - 'off' where key = 'moduly'`)
// usuwa autor albo prowadzący
ok(await M.rpc('stage_req_delete', { rid: id }))
ok(await H.rpc('stage_req_delete', { rid: id2 }))
assert.equal(ok(await M.rpc('stage_req_list', {})).list.length, 0)
// gość — nic
const G = createFakeClient(db)
err(await G.rpc('stage_req_add', { d, t: 'x' }), /.+/)

// konto z hasłem: bez potwierdzenia adresu nie ma go w „people”; po potwierdzeniu — prośba o dostęp
await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values (gen_random_uuid(), 'nowy@kns.pl', '{"full_name":"Nowy"}', null)`)
assert.equal((await db.query(`select * from people where email = 'nowy@kns.pl'`)).rows.length, 0)
await db.query(`update auth.users set email_confirmed_at = now() where email = 'nowy@kns.pl'`)
const p = (await db.query(`select * from people where email = 'nowy@kns.pl'`)).rows[0]
assert.equal(p.status, 'pending'); assert.equal(p.name, 'Nowy')
console.log('prośby o ogłoszenie i konta z hasłem: wszystkie testy OK')
