// Test: kody QR do linków (kody-qr.sql). node supabase/test-kody-qr.mjs
import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { setupDb, addUser, createFakeClient } from './fake-client.mjs'
import { ALL_SQL, allSql } from './migracje.mjs'

const db = new PGlite()
await setupDb(db, allSql(), ['admin@kns.pl'])
assert.ok(ALL_SQL.includes('kody-qr.sql'))
const user = async (email, roles, status = 'active') => {
  const u = await addUser(db, email, email)
  await db.query(`update people set status = $3, roles = $2 where email = $1`, [email, roles, status])
  return createFakeClient(db, u)
}
const M = await user('ania@kns.pl', ['czlonek']), B = await user('bartek@kns.pl', ['czlonek']), A = await user('szef@kns.pl', ['admin']), P = await user('nowy@kns.pl', [], 'pending')
const G = createFakeClient(db, null)
const ok = r => { assert.equal(r.error, null, r.error?.message); return r.data }
const err = (r, re) => assert.match(r.error?.message || '', re)
const day = d => new Date(Date.now() + d * 864e5).toISOString()
const save = (c, o) => c.rpc('qr_link_save', { code: null, nm: 'Obóz', link: 'https://example.com/zapisy?a=1', until: day(7), ...o })

const id = ok(await save(M, {}))
assert.match(id, /^[a-z2-9]{6}$/)
assert.deepEqual(ok(await G.rpc('qr_open', { code: id })), { state: 'ok', url: 'https://example.com/zapisy?a=1' })
assert.equal(ok(await G.rpc('qr_open', { code: id.toUpperCase() })).state, 'ok')
assert.equal(ok(await G.rpc('qr_open', { code: 'zzzzzz' })).state, 'none')
assert.equal(ok(await M.rpc('qr_links_list'))[0].opens, 2)
for (const link of ['javascript:alert(1)', 'example.com', 'https://kto@zly.pl/x', 'https://kns-nabo.netlify.app/q/' + id, '']) err(await save(M, { link }), /Link musi|krótki link/)
err(await save(M, { until: day(-1) }), /przyszłości/)
err(await save(P, {}), /dostępu/)
assert.ok((await save(G, {})).error)
// cudzy kod
assert.deepEqual(ok(await B.rpc('qr_links_list')), [])
err(await save(B, { code: id }), /autor/)
err(await B.rpc('qr_link_delete', { code: id }), /autor/)
assert.equal(ok(await A.rpc('qr_links_list')).length, 1)
// wygasanie i przedłużenie
ok(await save(M, { code: id, until: day(-1) }))
assert.deepEqual(ok(await G.rpc('qr_open', { code: id })), { state: 'expired' })
ok(await save(M, { code: id, until: null }))
assert.equal(ok(await G.rpc('qr_open', { code: id })).state, 'ok')
assert.ok((await M.from('qr_links').select('*')).error || !(await M.from('qr_links').select('*')).data?.length)
// moduł wyłączony
await db.query(`insert into site_settings (key, value) values ('moduly', '{"off":["qr"]}') on conflict (key) do update set value = excluded.value`)
err(await save(M, {}), /dostępu/)
assert.equal(ok(await G.rpc('qr_open', { code: id })).state, 'ok') // rozdane kody działają dalej
ok(await A.rpc('qr_link_delete', { code: id }))
assert.equal(ok(await G.rpc('qr_open', { code: id })).state, 'none')
console.log('kody-qr: OK')
