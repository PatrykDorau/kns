// Test: ankiety przypięte do wydarzenia (ankiety-wydarzenia.sql) — tworzy twórca wydarzenia (członek: krótki czas życia,
// limit 3, bez rozsyłania powiadomień), administrator — dłużej i z powiadomieniem; sprzątanie po terminie; usunięcie wydarzenia.
// node supabase/test-ankiety-wydarzenia.mjs
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'

const db = new PGlite()
const files = ['schema.sql', 'kalendarz.sql', 'powiadomienia.sql', 'zatwierdzanie.sql', 'profil.sql', 'sluzby.sql', 'skrzynka.sql', 'asb.sql', 'wiadomosci.sql', 'ankiety.sql', 'ankiety-wydarzenia.sql', 'ankiety-wydarzenia.sql']
await setupDb(db, files.map(n => fs.readFileSync(new URL('./' + n, import.meta.url), 'utf8')).join('\n'), ['admin@kns.pl'])
const admin = await addUser(db, 'admin@kns.pl', 'Admin')
const A = createFakeClient(db, admin)
const user = async (email, name) => {
  const u = await addUser(db, email, name)
  await db.query(`update people set status = 'active', name = $2, roles = '{czlonek}' where email = $1`, [email, name])
  return [u, createFakeClient(db, u)]
}
const [org, O] = await user('org@kns.pl', 'Ola')
const [, X] = await user('x@kns.pl', 'Xawery')
const ok = r => { assert.equal(r.error, null, r.error?.message); return r.data }
const err = (r, re) => assert.match(r.error?.message || '', re)
await db.query(`alter table events disable trigger user`)
for (const id of ['e1', 'e2', 'e3', 'e4']) await db.query(`insert into events (id, type, date, data, status, created_by) values ($1, 'inne', current_date + 2, '{"title":"Spotkanie ${id}"}', 'published', $2)`, [id, org.id])
await db.query(`alter table events enable trigger user`)
const Q = [{ id: 'q1', type: 'scale', label: 'Jak było?', required: true }]
const sv = (id, eid, extra = {}) => ({ id, title: 'Ocena ' + id, everyone: true, questions: Q, event_id: eid, ...extra })

// bez wydarzenia — członek nie może; do cudzego wydarzenia — też nie
err(await O.rpc('survey_save', { s: sv('a0', null) }), /pastor/)
err(await X.rpc('survey_save', { s: sv('a1', 'e1') }), /twórca/)
err(await O.rpc('survey_save', { s: sv('a1', 'nie-ma') }), /zapisz/)
// twórca wydarzenia — tak, otwarta do 30 dni po wydarzeniu, bez powiadomień
ok(await O.rpc('survey_save', { s: sv('a1', 'e1') }))
const row = (await db.query(`select event_id, expires::date - current_date as d from surveys where id = 'a1'`)).rows[0]
assert.equal(row.event_id, 'e1'); assert.equal(row.d, 32)
assert.equal((await db.query(`select count(*)::int n from inbox where title like 'Ankieta:%'`)).rows[0].n, 0)
// widoczna w liście u adresata, z wydarzeniem
const l = ok(await X.rpc('survey_board')).list
assert.equal(l[0].eventId, 'e1'); assert.equal(l[0].eventTitle, 'Spotkanie e1'); assert.equal(l[0].forMe, true); assert.equal(l[0].canManage, false)
ok(await X.rpc('survey_answer', { sid: 'a1', answers: { q1: 4 } }))
// twórca zmienia i widzi wyniki; wydarzenia nie da się podmienić
ok(await O.rpc('survey_save', { s: sv('a1', 'e2', { title: 'Nowy tytuł', questions: Q }) }))
assert.equal((await db.query(`select event_id from surveys where id = 'a1'`)).rows[0].event_id, 'e1')
assert.equal(ok(await O.rpc('survey_results', { sid: 'a1' })).responses.length, 1)
// limit 3 dla członka
ok(await O.rpc('survey_save', { s: sv('a2', 'e2') }))
ok(await O.rpc('survey_save', { s: sv('a3', 'e3') }))
err(await O.rpc('survey_save', { s: sv('a4', 'e4') }), /3 aktywne/)
// administrator: do wydarzenia — też 30 dni, z powiadomieniem; bez wydarzenia — bez wygasania
ok(await A.rpc('survey_save', { s: sv('b1', 'e4') }))
assert.equal((await db.query(`select expires::date - current_date as d from surveys where id = 'b1'`)).rows[0].d, 32)
assert.ok((await db.query(`select count(*)::int n from inbox where title = 'Ankieta: Ocena b1'`)).rows[0].n >= 2)
ok(await A.rpc('survey_save', { s: sv('b2', null) }))
assert.equal((await db.query(`select expires from surveys where id = 'b2'`)).rows[0].expires, null)
// po terminie — archiwum: zamknięta, wyniki zostają, nie da się otworzyć ani odpowiedzieć
await db.query(`update surveys set expires = now() - interval '1 minute' where id = 'a1'`)
const ar = ok(await O.rpc('survey_board')).list.find(s => s.id === 'a1')
assert.equal(ar.archived, true); assert.equal(ar.status, 'closed')
err(await X.rpc('survey_answer', { sid: 'a1', answers: { q1: 2 } }), /zamknięta/)
err(await O.rpc('survey_status', { sid: 'a1', st: 'open' }), /archiwum/)
assert.equal(ok(await O.rpc('survey_results', { sid: 'a1' })).responses.length, 1)
ok(await O.rpc('survey_save', { s: sv('a5', 'e4') })) // archiwalne nie liczą się do limitu
// po roku w archiwum — usunięta z odpowiedziami
await db.query(`update surveys set expires = now() - interval '366 days' where id = 'a1'`)
ok(await X.rpc('survey_board'))
assert.equal((await db.query(`select count(*)::int n from surveys where id = 'a1'`)).rows[0].n, 0)
assert.equal((await db.query(`select count(*)::int n from survey_responses where survey_id = 'a1'`)).rows[0].n, 0)
// usunięcie wydarzenia usuwa jego ankiety
await db.query(`delete from events where id = 'e2'`)
assert.equal((await db.query(`select count(*)::int n from surveys where id = 'a2'`)).rows[0].n, 0)
console.log('OK — ankiety do wydarzeń')
