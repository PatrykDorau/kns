// Test: wezwanie rodzica na rzutniku (dzieci-wezwania.sql) — numer dnia (wspólny dla rodzeństwa), wezwanie przez
// nauczyciela, lista dla rzutnika, powiadomienie rodzica, zdjęcie po odbiorze, ręczne i samoczynne po 20 minutach.
// node supabase/test-dzieci-wezwania.mjs
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'

const db = new PGlite()
const files = ['schema.sql', 'kalendarz.sql', 'powiadomienia.sql', 'zatwierdzanie.sql', 'profil.sql', 'sluzby.sql', 'skrzynka.sql', 'materialy.sql', 'dyspozycyjnosc.sql', 'widocznosc.sql', 'sluzby2.sql', 'lider-w-sluzbie.sql', 'dzieci.sql', 'dzieci-wezwania.sql', 'dzieci-wezwania.sql']
await setupDb(db, files.map(n => fs.readFileSync(new URL('./' + n, import.meta.url), 'utf8')).join('\n'), ['admin@kns.pl'])
const user = async (email, name, roles) => {
  const u = await addUser(db, email, name)
  await db.query(`update people set status = 'active', name = $2, roles = $3 where email = $1`, [email, name, roles])
  return [u, createFakeClient(db, u)]
}
const [, A] = await user('admin@kns.pl', 'Admin', ['czlonek', 'admin'])
const [r, R] = await user('rodzic@kns.pl', 'Rodzic', ['czlonek'])
const [, R2] = await user('inny@kns.pl', 'Inny', ['czlonek'])
const [n, N] = await user('naucz@kns.pl', 'Nauczycielka', ['czlonek'])
const ok = x => { assert.equal(x.error, null, x.error?.message); return x.data }
const err = (x, re) => assert.match(x.error?.message || '', re)
await db.query(`insert into ministries (id, name, kids) values ('szk', 'Kids Club', true)`)
await db.query(`insert into ministry_members (ministry_id, person, status) values ('szk', $1, 'active')`, [n.id])

// numery dnia: rodzeństwo wspólny, kolejny rodzic — następny
const zosia = ok(await R.rpc('kid_save', { k: { name: 'Zosia' } }))
const jas = ok(await R.rpc('kid_save', { k: { name: 'Jaś' } }))
const ola = ok(await R2.rpc('kid_save', { k: { name: 'Ola' } }))
const code = ok(await R.rpc('kid_checkin', { kid_ids: [zosia], r: 'Maluchy (2–4)' }))
ok(await R.rpc('kid_checkin', { kid_ids: [jas], r: '' }))
ok(await R2.rpc('kid_checkin', { kid_ids: [ola], r: '' }))
const mine = ok(await R.rpc('kids_mine')).kids
assert.equal(mine.find(k => k.id === zosia).today.num, 1); assert.equal(mine.find(k => k.id === jas).today.num, 1)
assert.equal(ok(await R2.rpc('kids_mine')).kids[0].today.num, 2)
assert.equal(ok(await N.rpc('kids_board')).find(k => k.name === 'Ola').num, 2)

// wezwanie: tylko nauczyciel; rzutnik (każdy członek) widzi numer; rodzic — powiadomienie
err(await R.rpc('kid_call', { n: '1' }), /nauczyciele/)
err(await N.rpc('kid_call', { n: 'za długi numer' }), /numer/)
let list = ok(await N.rpc('kid_call', { n: '1' }))
assert.deepEqual(list.map(c => [c.num, c.room]), [['1', 'Maluchy (2–4)']])
ok(await N.rpc('kid_call', { n: '1' })) // bez powtórzeń
ok(await N.rpc('kid_call', { n: '30', r: 'Sala B' })) // numer spoza meldunków (np. papierowa naklejka)
list = ok(await R2.rpc('kid_calls_list'))
assert.deepEqual(list.map(c => c.num), ['1', '30'])
err(await createFakeClient(db, null).rpc('kid_calls_list', {}), /permission|członków/)
assert.ok((await db.query(`select body from inbox where person = $1 and title = 'Prosimy o odbiór dziecka'`, [r.id])).rows[0].body.includes('Jaś, Zosia'))
assert.equal(ok(await R.rpc('kids_mine')).kids[0].today.called, true)
// komputer z rzutnikiem: pokazane na ekranie (widzi nauczyciel), zdjęte z ekranu
assert.equal(list[0].shown, false)
ok(await R2.rpc('kid_call_shown', { cid: list[0].id, on_: true }))
assert.equal(ok(await N.rpc('kid_calls_list'))[0].shown, true)
ok(await R2.rpc('kid_call_shown', { cid: list[0].id, on_: false }))
assert.equal(ok(await N.rpc('kid_calls_list'))[0].shown, false)
err(await createFakeClient(db, null).rpc('kid_call_shown', { cid: list[0].id }), /permission|członków/)
assert.equal(ok(await N.rpc('kids_board')).find(k => k.name === 'Zosia').called, true)

// odbiór zdejmuje wezwanie; ręczne zdjęcie; samo po 20 minutach
ok(await N.rpc('kid_pickup', { c: code }))
assert.deepEqual(ok(await N.rpc('kid_calls_list')).map(c => c.num), ['30'])
const c30 = ok(await N.rpc('kid_calls_list'))[0].id
err(await R.rpc('kid_call_clear', { cid: c30 }), /nauczyciele/)
assert.deepEqual(ok(await N.rpc('kid_call_clear', { cid: c30 })), [])
ok(await N.rpc('kid_call', { n: '2' }))
await db.query(`update kid_calls set created = now() - interval '21 minutes'`)
assert.deepEqual(ok(await N.rpc('kid_calls_list')), [])
ok(await N.rpc('kid_call', { n: '2' })) // po wygaśnięciu można wezwać ponownie
assert.equal(ok(await N.rpc('kid_call_clear', {})).length, 0)
// limit 12 naraz
for (let i = 10; i < 22; i++) ok(await N.rpc('kid_call', { n: String(i) }))
err(await N.rpc('kid_call', { n: '99' }), /12/)
// ponowny meldunek po odbiorze — nowy numer
ok(await R.rpc('kid_checkin', { kid_ids: [zosia], r: '' }))
assert.equal(ok(await R.rpc('kids_mine')).kids.find(k => k.id === zosia).today.num, 3)
console.log('OK — wezwania dzieci na rzutnik')
