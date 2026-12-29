// Wspólne dla testów: uruchamia ukrytą aplikację na wskazanym profilu i daje ev() do sterowania nią. Bez D3D11 w przechwytywaniu wideo:
// z testową kamerą Chromium wywracało wtedy proces kamery w ponad połowie uruchomień (kamera znikała z listy).
import { spawn } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

export const wait = ms => new Promise(r => setTimeout(r, ms))
const HELP = `const w=ms=>new Promise(r=>setTimeout(r,ms)), $$=q=>[...document.querySelectorAll(q)], s=window.rzutnik, u=window.rzutnikStream, st=u?.studio;
const byText=(t,q='button')=>$$(q).find(b=>b.innerText.trim()===t)||$$(q).find(b=>b.innerText.includes(t));
const clk=async(t,q)=>{const b=byText(t,q); if(!b) throw new Error('nie ma przycisku: '+t); b.click(); await w(250)};`

export async function app({ profile, port, args = [], env = {}, w = 1600, h = 900 }) {
  const e = { ...process.env, RZUTNIK_HIDDEN: '1', KNS_CUE_BASE: 'http://127.0.0.1:9', ...env }
  delete e.ELECTRON_RUN_AS_NODE
  const proc = spawn(createRequire(import.meta.url)('electron'), ['.', '--user-data-dir=' + profile, '--remote-debugging-port=' + port, '--use-fake-device-for-media-stream', '--disable-features=MediaFoundationD3D11VideoCapture', '--use-fake-ui-for-media-stream', ...args], { env: e, stdio: e.KNS_TEST_LOG ? ['ignore', 'ignore', fs.openSync(e.KNS_TEST_LOG, 'w')] : 'ignore' })
  let t
  for (let i = 0; i < 40 && !t; i++) {
    await wait(500)
    try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page' && !/output|stage/i.test(x.url)) } catch { /* startuje */ }
  }
  if (!t) { proc.kill(); throw new Error('Brak okna') }
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise(r => ws.addEventListener('open', r))
  let n = 0
  const pend = new Map(), errors = []
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data)
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
    if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300))
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' ').slice(0, 300))
  })
  const send = (method, params = {}) => new Promise(r => { const i = ++n; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async x => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${HELP}${x}})()`, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'błąd')
    return r.result?.result?.value
  }
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  const shot = async f => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')) }
  const until = async (x, ms = 15000) => { const end = Date.now() + ms; for (;;) { if (await ev(x)) return true; if (Date.now() > end) return false; await wait(300) } }
  return { proc, ev, send, shot, until, errors, close: async () => { ws.close(); proc.kill(); await wait(1200) } }
}
