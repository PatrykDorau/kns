// Test: prośby o ogłoszenie (prosby-ogloszen.sql) i konta z hasłem (haslo.sql) — dodanie, powiadomienie organizatorów
// i prowadzącego z programu, lista, odhaczanie (kto), usuwanie; konto z hasłem w „people” dopiero po potwierdzeniu adresu.
// node supabase/test-prosby-ogloszen.mjs
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'

const db = new PGlite()
const files = ['schema.sql', 'kalendarz.sql', 'powiadomienia.sql', 'zatwierdzanie.sql', 'profil.sql', 'sluzby.sql', 'skrzynka.sql', 'haslo.sql', 'prosby-ogloszen.sql', 'prosby-ogloszen.sql']
await setupDb(db, files.map(n => fs.readFileSync(new URL('./' + n, import.meta.url), 'utf8')).join('\n'), ['admin@kns.pl'])
const user = async (email, name, roles) => {
  const u = await addUser(db, email, name)
  await db.query(`update people set status = 'active', name = $2, roles = $3 where email = $1`, [email, name, roles])
  return [u, createFakeClient(db, u)]
}
const [, O] = await user('org@kns.pl', 'Ola Organizator', ['czlonek', 'organizator'])
const [, H] = await user('jan@kns.pl', 'Jan Prowadzący', ['czlonek'])
const [, M] = await user('marek@kns.pl', 'Marek', ['czlonek'])
const [, E] = await user('ed@kns.pl', 'Edyta', ['czlonek', 'admin'])
const ok = r => { assert.equal(r.error, null, r.error?.message); return r.data }
const err = (r, re) => assert.match(r.error?.message || '', re)
const box = async email => (await db.query(`select i.* from inbox i join people p on p.id = i.person where p.email = $1`, [email])).rows
const d = (await db.query(`select (current_date + 4)::text d`)).rows[0].d
await db.query(`insert into services (id, date, data) values ('s1', $1, $2)`, [d, JSON.stringify({ id: 's1', date: d, program: [{ category: 'prowadzenie', person: 'Jan Prowadzący' }] })])

err(await M.rpc('stage_req_add', { d, t: ' ' }), /Wpisz/)
err(await M.rpc('stage_req_add', { d: '2020-01-01', t: 'Stare' }), /Wybierz/)
const id = ok(await M.rpc('stage_req_add', { d, t: 'Szlachetna Paczka — dary do 10.12' }))
assert.equal((await box('org@kns.pl')).length, 1, 'organizator powiadomiony')
assert.equal((await box('jan@kns.pl')).length, 1, 'prowadzący z programu powiadomiony')
assert.equal((await box('ed@kns.pl')).length, 0)
assert.equal((await box('org@kns.pl'))[0].url, './do-ogloszenia')
// lista: każdy członek widzi; odhacza prowadzący (zapisane kto)
const l = ok(await H.rpc('stage_req_list', {}))
assert.equal(l.length, 1); assert.equal(l[0].author, 'Marek'); assert.equal(l[0].mine, false); assert.equal(l[0].canDelete, false)
ok(await H.rpc('stage_req_mark', { rid: id, on_: true }))
const l2 = ok(await M.rpc('stage_req_list', {}))
assert.equal(l2[0].done, true); assert.equal(l2[0].doneBy, 'Jan Prowadzący'); assert.equal(l2[0].canDelete, true)
ok(await H.rpc('stage_req_mark', { rid: id, on_: false }))
assert.equal(ok(await M.rpc('stage_req_list', {}))[0].doneBy, '')
// usuwa autor albo osoba z prawem edycji; inny członek — nie
err(await H.rpc('stage_req_delete', { rid: id }), /autor/)
ok(await E.rpc('stage_req_delete', { rid: id }))
assert.equal(ok(await M.rpc('stage_req_list', {})).length, 0)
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
