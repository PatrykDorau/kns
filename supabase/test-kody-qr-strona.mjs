// Test: funkcja /q/<kod> (netlify/functions/q.mjs) z udawaną bazą. node supabase/test-kody-qr-strona.mjs
import assert from 'node:assert/strict'
import q from '../netlify/functions/q.mjs'
const open = (path, answer, ok = true) => q(new Request('https://x.test' + path), null, async () => ({ ok, json: async () => answer }))
let r = await open('/q/abc234', { state: 'ok', url: 'https://example.com/a?b=1' })
assert.equal(r.status, 302); assert.equal(r.headers.get('location'), 'https://example.com/a?b=1')
r = await open('/q/abc234', { state: 'expired' }); assert.equal(r.status, 410); assert.match(await r.text(), /wygasł/)
assert.equal((await open('/q/abc234', { state: 'none' })).status, 404)
assert.equal((await open('/q/%3Cb%3E', null)).status, 404)
assert.equal((await open('/q/abc234', null, false)).status, 502)
assert.equal((await open('/q/abc234', { state: 'ok', url: 'javascript:alert(1)' })).status, 404)
console.log('kody-qr-strona: OK')
