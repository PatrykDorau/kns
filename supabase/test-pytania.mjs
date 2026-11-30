// Test: pytania (Q&A) do wydarzenia (pytania.sql) — włączenie przez twórcę, pytania gości bez konta, łapki w górę,
// moderacja (moderator wybrany, twórca), ukrywanie, „teraz”, zamknięcie, limity.
// node supabase/test-pytania.mjs
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'

const db = new PGlite()
const files = ['schema.sql', 'kalendarz.sql', 'powiadomienia.sql', 'zatwierdzanie.sql', 'pytania.sql', 'pytania.sql']
await setupDb(db, files.map(n => fs.readFileSync(new URL('./' + n, import.meta.url), 'utf8')).join('\n'), ['admin@kns.pl'])
const user = async (email, name) => {
  const u = await addUser(db, email, name)
  await db.query(`update people set status = 'active', name = $2, roles = '{czlonek}' where email = $1`, [email, name])
  return [u, createFakeClient(db, u)]
}
const [org, O] = await user('org@kns.pl', 'Ola')
const [mod, M] = await user('mod@kns.pl', 'Marek')
const [, X] = await user('x@kns.pl', 'Xawery')
const G = createFakeClient(db, null)
const ok = r => { assert.equal(r.error, null, r.error?.message); return r.data }
const err = (r, re) => assert.match(r.error?.message || '', re)
await db.query(`insert into events (id, type, date, data, status, created_by) values ('konf', 'konferencja', current_date + 3, '{"title":"Konferencja Na Skale","place":"Hotel"}', 'published', $1)`, [org.id])

assert.equal(ok(await O.rpc('qa_info', { eid: 'konf' })), null, 'jeszcze wyłączone')
err(await X.rpc('qa_setup', { eid: 'konf' }), /twórca/)
err(await O.rpc('qa_setup', { eid: 'nie-ma' }), /zapisz/)
const t = ok(await O.rpc('qa_setup', { eid: 'konf', on_: true, mods: [mod.id] }))
assert.match(t, /^[0-9a-f]{16}$/)
const info = ok(await O.rpc('qa_info', { eid: 'konf' }))
assert.equal(info.manage, true); assert.deepEqual(info.moderators.map(p => p.name), ['Marek'])
assert.equal(ok(await X.rpc('qa_info', { eid: 'konf' })).manage, false)
err(await G.rpc('qa_info', { eid: 'konf' }), /członków|permission/)
err(await G.rpc('qa_setup', { eid: 'konf' }), /permission|twórca/)

// gość bez konta
const v1 = 'guest-aaaaaaaaaaaa', v2 = 'guest-bbbbbbbbbbbb'
const pub = ok(await G.rpc('qa_public', { t, v: v1 }))
assert.equal(pub.title, 'Konferencja Na Skale'); assert.equal(pub.open, true); assert.equal(pub.mod, false); assert.deepEqual(pub.questions, [])
assert.equal(ok(await G.rpc('qa_public', { t: 'zly', v: v1 })), null)
err(await G.rpc('qa_ask', { t, v: 'krotki', body: 'Pytanie?' }), /Odśwież/)
err(await G.rpc('qa_ask', { t, v: v1, body: ' a ' }), /Wpisz/)
err(await G.rpc('qa_ask', { t, v: v1, body: 'x'.repeat(501) }), /500/)
const q1 = ok(await G.rpc('qa_ask', { t, v: v1, body: '  Jak   modlić się codziennie? ', name: 'Ania' }))
const q2 = ok(await X.rpc('qa_ask', { t, v: null, body: 'Co z dziećmi w trakcie?' }))
err(await G.rpc('qa_ask', { t, v: v2, body: 'jak modlić się codziennie?' }), /już jest/)
let p = ok(await G.rpc('qa_public', { t, v: v1 }))
assert.equal(p.questions.length, 2)
assert.equal(p.questions[0].body, 'Jak modlić się codziennie?'); assert.equal(p.questions[0].name, 'Ania'); assert.equal(p.questions[0].mine, true)
assert.equal(p.questions[1].mine, false)

// łapki: jedna od urządzenia, cofnięcie
assert.equal(ok(await G.rpc('qa_vote', { t, v: v2, qid: q1, up: true })), 1)
assert.equal(ok(await G.rpc('qa_vote', { t, v: v2, qid: q1, up: true })), 1, 'drugi raz nic')
assert.equal(ok(await X.rpc('qa_vote', { t, v: null, qid: q1, up: true })), 2)
assert.equal(ok(await X.rpc('qa_vote', { t, v: null, qid: q1, up: false })), 1)
assert.equal(ok(await G.rpc('qa_public', { t, v: v2 })).questions[0].voted, true)

// moderacja
err(await G.rpc('qa_mod', { t, qid: q2, act: 'hidden', v: v1 }), /moderuje/)
err(await X.rpc('qa_mod', { t, qid: q1, act: 'answered' }), /moderuje/)
ok(await M.rpc('qa_mod', { t, qid: q2, act: 'hidden' }))
assert.equal(ok(await G.rpc('qa_public', { t, v: v1 })).questions.length, 1, 'ukryte znika u gości')
p = ok(await M.rpc('qa_public', { t, v: null }))
assert.equal(p.mod, true); assert.equal(p.questions.length, 2, 'moderator widzi ukryte')
err(await G.rpc('qa_vote', { t, v: v1, qid: q2 }), /Nie ma/)
ok(await M.rpc('qa_mod', { t, qid: q2, act: 'open' }))
ok(await O.rpc('qa_mod', { t, qid: q1, act: 'now' }))
ok(await O.rpc('qa_mod', { t, qid: q2, act: 'now' }))
p = ok(await O.rpc('qa_public', { t }))
assert.deepEqual(p.questions.map(q => q.status), ['open', 'now'], 'tylko jedno „teraz”')
ok(await O.rpc('qa_mod', { t, qid: q2, act: 'answered' }))
err(await O.rpc('qa_mod', { t, qid: q2, act: 'xx' }), /Nieznane/)
assert.equal(ok(await O.rpc('qa_info', { eid: 'konf' })).answered, 1)
// autor usuwa swoje, cudzego nie
err(await G.rpc('qa_mod', { t, qid: q2, act: 'delete', v: v1 }), /moderuje/)
ok(await G.rpc('qa_mod', { t, qid: q1, act: 'delete', v: v1 }))
assert.equal(ok(await O.rpc('qa_public', { t })).questions.length, 1)

// zamknięcie
err(await X.rpc('qa_open', { t, on_: false }), /moderuje/)
ok(await M.rpc('qa_open', { t, on_: false }))
assert.equal(ok(await G.rpc('qa_public', { t, v: v1 })).open, false)
err(await G.rpc('qa_ask', { t, v: v1, body: 'Jeszcze jedno?' }), /zamknięte/)
ok(await O.rpc('qa_setup', { eid: 'konf', on_: true, mods: null }))
assert.deepEqual(ok(await O.rpc('qa_info', { eid: 'konf' })).moderators.map(p => p.name), ['Marek'], 'bez mods — moderatorzy bez zmian')

// limit: 5 pytań na 10 minut z urządzenia
for (let i = 0; i < 5; i++) ok(await G.rpc('qa_ask', { t, v: v2, body: 'Pytanie numer ' + i }))
err(await G.rpc('qa_ask', { t, v: v2, body: 'Pytanie numer 6' }), /Za dużo/)
// tabele zamknięte
err(await G.from('qa_questions').select('*'), /permission/)
err(await X.from('qa_votes').select('*'), /permission/)
// usunięcie wydarzenia usuwa pytania
await db.query(`delete from events where id = 'konf'`)
assert.equal((await db.query(`select count(*)::int n from qa_questions`)).rows[0].n, 0)
console.log('OK — pytania (Q&A)')

// czas życia: 30 dni po wydarzeniu otwarte, potem archiwum (tylko do odczytu), po roku znika; członek — najwyżej 3 aktywne
const [mem, Mem] = await user('mem@kns.pl', 'Mela')
await db.exec('alter table events disable trigger events_moderate')
for (const i of [1, 2, 3, 4]) await db.query(`insert into events (id, type, date, data, status, created_by) values ($1, 'inne', current_date - 1, '{"title":"Spotkanie"}', 'published', $2)`, ['m' + i, mem.id])
await db.exec('alter table events enable trigger events_moderate')
const tm = ok(await Mem.rpc('qa_setup', { eid: 'm1' }))
assert.equal((await db.query(`select expires::date - current_date as d from qa_boards where event_id = 'm1'`)).rows[0].d, 29, '30 dni po wydarzeniu')
ok(await Mem.rpc('qa_setup', { eid: 'm2' })); ok(await Mem.rpc('qa_setup', { eid: 'm3' }))
err(await Mem.rpc('qa_setup', { eid: 'm4' }), /3 aktywne/)
const qm = ok(await G.rpc('qa_ask', { t: tm, v: v1, body: 'Pytanie do spotkania' }))
// archiwum: widać, ale nie da się pytać, głosować ani otworzyć
await db.query(`update qa_boards set expires = now() - interval '1 minute' where event_id = 'm1'`)
const arch = ok(await G.rpc('qa_public', { t: tm, v: v1 }))
assert.equal(arch.archived, true); assert.equal(arch.open, false); assert.equal(arch.questions.length, 1)
err(await G.rpc('qa_ask', { t: tm, v: v1, body: 'Jeszcze?' }), /zamknięte/)
err(await G.rpc('qa_vote', { t: tm, v: v2, qid: qm }), /archiwum/)
err(await Mem.rpc('qa_open', { t: tm, on_: true }), /archiwum/)
err(await Mem.rpc('qa_mod', { t: tm, qid: qm, act: 'answered' }), /archiwum/)
assert.equal(ok(await Mem.rpc('qa_info', { eid: 'm1' })).archived, true)
ok(await Mem.rpc('qa_setup', { eid: 'm4' })) // archiwalne nie liczą się do limitu
// po roku w archiwum — znika
await db.query(`update qa_boards set expires = now() - interval '366 days' where event_id = 'm1'`)
assert.equal(ok(await G.rpc('qa_public', { t: tm, v: v1 })), null, 'po roku niewidoczne')
ok(await Mem.rpc('qa_setup', { eid: 'm4' }))
assert.equal((await db.query(`select count(*)::int n from qa_boards where event_id = 'm1'`)).rows[0].n, 0, 'po roku wyczyszczone')
assert.equal((await db.query(`select count(*)::int n from qa_questions where event_id = 'm1'`)).rows[0].n, 0)
err(await X.rpc('qa_remove', { eid: 'm4' }), /usuwa/)
ok(await Mem.rpc('qa_remove', { eid: 'm4' }))
assert.equal(ok(await Mem.rpc('qa_info', { eid: 'm4' })), null)
console.log('OK — czas życia pytań')

// ekran pytań na rzutniku: tło, prośba moderatora → lista na komputerze z rzutnikiem → przyjęcie / zdjęcie
await db.exec('alter table events disable trigger events_moderate')
await db.query(`insert into events (id, type, date, data, status, created_by) values ('scr', 'konferencja', current_date, '{"title":"Spotkanie z gościem"}', 'published', $1)`, [org.id])
await db.exec('alter table events enable trigger events_moderate')
const ts = ok(await O.rpc('qa_setup', { eid: 'scr', on_: true, mods: [mod.id] }))
err(await X.rpc('qa_screen_bg', { t: ts, bg: 'jasne' }), /moderuje/)
err(await O.rpc('qa_screen_bg', { t: ts, bg: 'disco' }), /Nieznane/)
ok(await O.rpc('qa_screen_bg', { t: ts, bg: 'brak' }))
assert.equal(ok(await G.rpc('qa_public', { t: ts, v: v1 })).bg, 'brak')
assert.equal(ok(await G.rpc('qa_public', { t: ts, v: v1 })).screen, '')
err(await X.rpc('qa_screen_request', { t: ts }), /moderuje/)
err(await G.rpc('qa_screen_list', {}), /permission/)
assert.equal(ok(await M.rpc('qa_screen_request', { t: ts })), 'wait')
const waiting = ok(await X.rpc('qa_screen_list', {}))
assert.equal(waiting.length, 1); assert.equal(waiting[0].token, ts); assert.equal(waiting[0].by, 'Marek'); assert.equal(waiting[0].title, 'Spotkanie z gościem')
assert.equal(ok(await G.rpc('qa_public', { t: ts, v: v1 })).screen, 'wait')
ok(await X.rpc('qa_screen_ack', { eid: 'scr', on_: true }))
assert.deepEqual(ok(await X.rpc('qa_screen_list', {})), [])
assert.equal(ok(await G.rpc('qa_public', { t: ts, v: v1 })).screen, 'on')
assert.equal(ok(await M.rpc('qa_screen_request', { t: ts })), 'on', 'już na rzutniku — bez nowej prośby')
ok(await X.rpc('qa_screen_ack', { eid: 'scr', on_: false }))
assert.equal(ok(await G.rpc('qa_public', { t: ts, v: v1 })).screen, '')
// wydarzenie kilkudniowe: 30 dni od dnia końca
await db.exec('alter table events disable trigger events_moderate')
await db.query(`insert into events (id, type, date, data, status, created_by) values ('wyj', 'wyjazd', current_date, jsonb_build_object('title', 'Obóz', 'endDate', to_char(current_date + 5, 'YYYY-MM-DD')), 'published', $1)`, [org.id])
await db.exec('alter table events enable trigger events_moderate')
ok(await O.rpc('qa_setup', { eid: 'wyj' }))
assert.equal((await db.query(`select expires::date - current_date as d from qa_boards where event_id = 'wyj'`)).rows[0].d, 35, '30 dni po ostatnim dniu')
console.log('OK — ekran pytań na rzutniku')
