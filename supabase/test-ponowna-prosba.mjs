// Test: ponowna prośba o dostęp po odrzuceniu (ponowna-prosba.sql) — raz na dobę, powrót do oczekujących,
// powiadomienie administratorów; przywrócenie przez administratora.
// node supabase/test-ponowna-prosba.mjs
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'

const db = new PGlite()
const files = ['schema.sql', 'kalendarz.sql', 'powiadomienia.sql', 'zatwierdzanie.sql', 'profil.sql', 'sluzby.sql', 'skrzynka.sql', 'ponowna-prosba.sql', 'ponowna-prosba.sql']
await setupDb(db, files.map(n => fs.readFileSync(new URL('./' + n, import.meta.url), 'utf8')).join('\n'), ['admin@kns.pl'])
const admin = await addUser(db, 'admin@kns.pl', 'Admin')
const A = createFakeClient(db, admin)
const nowy = await addUser(db, 'nowy@kns.pl', 'Nowy')
const N = createFakeClient(db, nowy)
const ok = r => { assert.equal(r.error, null, r.error?.message); return r.data }
const err = (r, re) => assert.match(r.error?.message || '', re)
const status = async () => (await db.query(`select status from people where email = 'nowy@kns.pl'`)).rows[0].status

err(await N.rpc('person_ask_again', {}), /nie jest odrzucone/)
ok(await A.rpc('set_person', { person_email: 'nowy@kns.pl', new_status: 'rejected' }))
err(await N.rpc('person_ask_again', {}), /raz na dobę/, 'od razu po odrzuceniu — nie')
await db.query(`update people set requested = now() - interval '3 days', changed = now() - interval '2 days' where email = 'nowy@kns.pl'`)
ok(await N.rpc('person_ask_again', {}))
assert.equal(await status(), 'pending')
const box = (await db.query(`select i.title from inbox i join people p on p.id = i.person where p.email = 'admin@kns.pl'`)).rows
assert.deepEqual(box.map(r => r.title), ['Ponowna prośba o dostęp'])
// administrator może też przywrócić ręcznie (odrzucone → aktywne)
ok(await A.rpc('set_person', { person_email: 'nowy@kns.pl', new_status: 'rejected' }))
ok(await A.rpc('set_person', { person_email: 'nowy@kns.pl', new_status: 'active' }))
assert.equal(await status(), 'active')
err(await createFakeClient(db, null).rpc('person_ask_again', {}), /permission|Zaloguj/)
console.log('OK — ponowna prośba o dostęp')
