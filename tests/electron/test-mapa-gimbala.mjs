// Mapa gimbala: przybliżanie w miejscu kursora, przesuwanie i granice zakresu. node tests/electron/test-mapa-gimbala.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const src = ts.transpileModule(fs.readFileSync('src/renderer/services/gimbal/mapView.ts', 'utf8'), { compilerOptions: { module: 'ESNext', target: 'ES2022' } }).outputText
const { FULL, MIN_SPAN, zoomView, panView, sameView, inView, gridOf } = await import('data:text/javascript,' + encodeURIComponent(src))

const v = { x0: -30, x1: 30, y0: -15, y1: 15 }, at = { yaw: 10, pitch: 5 }
const z = zoomView(v, 2, at)
assert.equal(z.x1 - z.x0, 30); assert.equal(z.y1 - z.y0, 15)
assert.ok(Math.abs((at.yaw - z.x0) / 30 - (at.yaw - v.x0) / 60) < 1e-9, 'punkt zostaje pod kursorem')
assert.ok(sameView(zoomView(z, 0.5, at), v), 'oddalenie cofa przybliżenie')
let far = v; for (let i = 0; i < 20; i++) far = zoomView(far, 0.7, at)
assert.ok(sameView(far, FULL), 'oddalanie kończy się na całym zakresie')
let near = v; for (let i = 0; i < 40; i++) near = zoomView(near, 1.5, at)
assert.ok(Math.abs(near.x1 - near.x0 - MIN_SPAN) < 1e-9); assert.ok(inView(near, at))
const p = panView(v, 500, -500)
assert.deepEqual([p.x0, p.x1, p.y0, p.y1], [120, 180, -90, -60], 'przesuwanie nie wychodzi poza zakres i nie zmienia skali')
assert.deepEqual(gridOf(-180, 180), [-135, -90, -45, 0, 45, 90, 135])
for (const s of [8, 20, 60, 120, 360]) { const n = gridOf(-s / 2, s / 2).length; assert.ok(n >= 3 && n <= 8, s + '°: ' + n + ' linii') }
console.log('mapa gimbala: wszystkie testy OK')
