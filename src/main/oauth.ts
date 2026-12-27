// Logowanie Google w zwykłej przeglądarce (Google nie pozwala na to w oknie aplikacji) — wspólne dla Dysku i YouTube.
// Przeglądarka po zgodzie wraca na chwilowy adres 127.0.0.1 na tym komputerze. Dopóki logowanie trwa, można otworzyć jego
// stronę jeszcze raz (ktoś zamknął kartę) albo z niego zrezygnować: again() i cancel().
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface LoginState { on: boolean, kind?: string, denied?: boolean }
interface Options {
  kind: 'google' | 'yt'
  url: (p: { redirect: string, challenge: string, state: string }) => string
  open: (url: string) => void
  // wymiana kodu na dostęp; karta w przeglądarce czeka na wynik, więc nie ogłasza sukcesu na wyrost
  finish: (p: { code: string, redirect: string, verifier: string }) => Promise<{ title: string, text: string }>
  onState?: (s: LoginState) => void
  onDone?: () => void
  limit?: number
}
export const LOGIN_LIMIT = 15 * 60000
let pending: { url: string, open: (url: string) => void, cancel: (msg?: string) => void } | null = null

export function loginAgain() { if (pending?.url) pending.open(pending.url); return !!pending?.url }
export function loginUrl() { return pending?.url || '' }
export function loginCancel() { pending?.cancel(); return true }

const esc = (s: string) => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
function logo() {
  for (const dir of ['dist', 'public']) try { return 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '../..', dir, 'znak.png')).toString('base64') } catch { /* w trybie dev bez dist */ }
  return ''
}
const TICK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>', CROSS = '<path d="M7 7l10 10M17 7L7 17"/>'
export function page({ ok, title, text, again }: { ok: boolean, title: string, text: string, again?: string }) {
  const pic = logo()
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>${pic ? `<link rel="icon" href="${pic}">` : ''}<style>
*{box-sizing:border-box;margin:0}
body{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:36px;padding:32px 24px;background:#1a1a1a;color:#f4f4f2;font:16px/1.55 "Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.who{display:flex;align-items:center;gap:12px;font-weight:600}.who img{height:34px}
main{width:min(460px,100%);padding:40px 36px 36px;border-radius:20px;background:#242424;text-align:center}
.mark{width:64px;height:64px;margin:0 auto 22px;display:grid;place-items:center;border-radius:50%;background:${ok ? '#3fbf6a' : '#e5484d'}}
.mark svg{width:34px;height:34px;fill:none;stroke:${ok ? '#0b2a16' : '#fff'};stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
h1{font-size:26px;line-height:1.2;font-weight:700;letter-spacing:-.01em;text-wrap:balance}
p{margin-top:12px;color:#c4c4c0;text-wrap:pretty}
a{display:inline-block;margin-top:24px;padding:11px 22px;border-radius:12px;background:#f4f4f2;color:#1a1a1a;font-weight:600;text-decoration:none}
a:hover{background:#fff}a:focus-visible{outline:3px solid #f2a53c;outline-offset:3px}
@media (prefers-reduced-motion:no-preference){main{animation:in .35s ease-out}@keyframes in{from{opacity:0;transform:translateY(10px)}}${ok ? '.mark path{stroke-dasharray:24;animation:draw .45s .15s ease-out backwards}@keyframes draw{from{stroke-dashoffset:24}}' : ''}}
</style></head><body><div class="who">${pic ? `<img src="${pic}" alt="">` : ''}Kościół Na Skale</div>
<main><div class="mark"><svg viewBox="0 0 24 24" aria-hidden="true">${ok ? TICK : CROSS}</svg></div><h1>${esc(title)}</h1><p>${esc(text)}</p>${again ? `<a href="${esc(again)}">Zaloguj jeszcze raz</a>` : ''}</main></body></html>`
}

export function browserLogin(o: Options): Promise<void> {
  pending?.cancel('Zaczęto nowe logowanie.') // nowe zastępuje poprzednie
  const b64 = (n: Buffer) => n.toString('base64url')
  const verifier = b64(crypto.randomBytes(32)), challenge = b64(crypto.createHash('sha256').update(verifier).digest()), state = b64(crypto.randomBytes(16))
  return new Promise<void>((resolve, reject) => {
    let redirect = '', busy = false, over = false
    const end = (err?: Error) => {
      if (over) return
      over = true; clearTimeout(timer); server.close()
      if (pending === me) { pending = null; o.onState?.({ on: false }) }
      if (err) reject(err); else resolve()
    }
    const me = { url: '', open: o.open, cancel: (msg = 'Logowanie anulowane.') => end(Object.assign(new Error(msg), { cancelled: true })) }
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const show = (html: string, status = 200) => new Promise<void>(r => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close', 'Cache-Control': 'no-store' }).end(html, () => r()) })
      if (url.pathname !== '/' || url.searchParams.get('state') !== state) { res.writeHead(404, { Connection: 'close' }).end(); return }
      if (busy || over) { await show(page({ ok: true, title: 'To logowanie już się zakończyło', text: 'Wróć do aplikacji.' })); return }
      const code = url.searchParams.get('code')
      if (!code) { // odmowa albo pomyłka: aplikacja czeka dalej, a stąd można spróbować od nowa
        o.onState?.({ on: true, kind: o.kind, denied: true })
        await show(page({ ok: false, title: 'Nie zalogowano', text: 'Zabrakło zgody na dostęp do konta. Spróbuj jeszcze raz albo anuluj logowanie w aplikacji.', again: me.url })); return
      }
      busy = true
      try {
        const done = await o.finish({ code, redirect, verifier })
        await show(page({ ok: true, ...done })); end(); o.onDone?.()
      } catch (e) {
        await show(page({ ok: false, title: 'Logowanie się nie udało', text: (e as Error).message + ' Wróć do aplikacji i spróbuj ponownie.' })); end(e as Error); o.onDone?.()
      }
    })
    const timer = setTimeout(() => end(new Error('Logowanie nie zostało dokończone w ciągu 15 minut. Zaloguj się ponownie.')), o.limit || LOGIN_LIMIT)
    server.on('error', e => end(e))
    pending = me
    server.listen(0, '127.0.0.1', () => {
      if (over) { server.close(); return }
      redirect = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      me.url = o.url({ redirect, challenge, state })
      o.onState?.({ on: true, kind: o.kind })
      o.open(me.url)
    })
  })
}
