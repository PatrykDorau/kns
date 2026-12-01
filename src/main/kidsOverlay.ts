// Wezwanie rodzica na rzutniku (moduł Kids Club w aplikacji w telefonie): numery dzieci do odbioru w ładnej nakładce nad
// obrazem rzutnika. Osobne przezroczyste okno nad oknem rzutnika, wyłączone z przechwytywania obrazu
// (setContentProtection — Windows: WDA_EXCLUDEFROMCAPTURE), więc nie trafia do obrazu rzutnika wysyłanego na stream.
// Panel sterowania co kilka sekund podaje listę wezwań i miejsce nakładki (kids:overlay).
import { BrowserWindow } from 'electron'

// inPage — wezwanie rysuje samo okno rzutnika (pewnie widoczne); osobne okno tylko, gdy obraz ekranu rzutnika idzie na stream
// (wtedy nakładka musi być poza przechwytywaniem — przezroczyste okno z ochroną przed przechwytywaniem)
export type KidsState = { calls: { id: number, num: string, room?: string }[], pos: string, test?: boolean, inPage?: boolean }
const POS = ['top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right']

// strona nakładki (bez plików i skryptów z zewnątrz); stan przychodzi przez executeJavaScript → window.show(state)
const PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:"Bricolage Grotesque","Segoe UI",system-ui,sans-serif}
#k{position:fixed;display:flex;align-items:center;gap:1.6vw;max-width:88vw;padding:1.3vw 1.8vw 1.3vw 1.4vw;border-radius:1.6vw;
 background:rgba(22,15,11,.92);color:#fff8ee;box-shadow:0 1.2vw 3.5vw rgba(0,0,0,.45),inset 0 0 0 .12vw rgba(246,168,54,.55);
 transition:opacity .45s ease,transform .55s cubic-bezier(.2,.8,.2,1);opacity:0}
#k.on{opacity:1;transform:none!important}
#k.top{top:3vh;left:50%;translate:-50% 0;transform:translateY(-3vh)}
#k.bottom{bottom:4vh;left:50%;translate:-50% 0;transform:translateY(3vh)}
#k.top-left{top:3vh;left:2.5vw;transform:translateY(-3vh)}
#k.top-right{top:3vh;right:2.5vw;transform:translateY(-3vh)}
#k.bottom-left{bottom:4vh;left:2.5vw;transform:translateY(3vh)}
#k.bottom-right{bottom:4vh;right:2.5vw;transform:translateY(3vh)}
#ic{flex:none;display:grid;place-items:center;width:4.2vw;height:4.2vw;border-radius:1.1vw;background:#f6a836;color:#241505}
#ic svg{width:2.6vw;height:2.6vw}
#t{flex:0 1 auto;display:flex;flex-direction:column;gap:.25vw;min-width:0;white-space:nowrap}
#t small{font-size:1.15vw;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#f6a836}
#t span{font-size:1.5vw;font-weight:600;color:#f3d7ae}
#n{flex:none;display:flex;flex-wrap:wrap;gap:.7vw;max-width:58vw;margin-left:.4vw}
#n b{display:grid;place-items:center;min-width:5.4vw;height:5.4vw;padding:0 1vw;box-sizing:border-box;border-radius:1.1vw;background:#fff8ee;color:#1b120c;
 font-size:3.4vw;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums;animation:pop .6s cubic-bezier(.2,.8,.2,1)}
@keyframes pop{from{transform:scale(.6);opacity:0}}
#k.ping{animation:ping 1.2s ease-in-out 3}
@keyframes ping{50%{box-shadow:0 1.2vw 3.5vw rgba(0,0,0,.45),inset 0 0 0 .3vw #f6a836}}
</style></head><body><div id="k" class="top"><div id="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="6" r="3"/><path d="M8 21v-6l-2-3 3-2h6l3 2-2 3v6"/></svg></div>
<div id="t"><small>Prosimy o odbiór dziecka</small><span id="r"></span></div><div id="n"></div></div>
<script>
let last = ''
window.show = s => {
  const k = document.getElementById('k'), n = document.getElementById('n'), calls = s.calls || []
  k.className = s.pos + (calls.length ? ' on' : '')
  const key = calls.map(c => c.num).join(',')
  if (key === last) return
  const fresh = calls.some(c => !last.split(',').includes(c.num))
  last = key
  n.innerHTML = ''
  for (const c of calls) { const b = document.createElement('b'); b.textContent = c.num; n.appendChild(b) }
  document.getElementById('r').textContent = calls.length > 1 ? 'Rodzice — zapraszamy do sali' : 'Rodzic — zapraszamy do sali'
  if (fresh) { k.classList.remove('ping'); void k.offsetWidth; k.classList.add('ping') }
}
</script></body></html>`

export function createKidsOverlay(getOutput: () => BrowserWindow | null, toPage: (s: KidsState) => void = () => {}) {
  let win: BrowserWindow | null = null
  let state: KidsState = { calls: [], pos: 'top' }
  let ready = false
  const wired = new WeakSet<BrowserWindow>() // okna rzutnika z podpiętym przesuwaniem nakładki
  const push = () => { if (win && ready && !win.isDestroyed()) win.webContents.executeJavaScript('window.show(' + JSON.stringify(state) + ')').catch(() => {}) }
  function close() { if (win && !win.isDestroyed()) win.destroy(); win = null; ready = false }
  function place() {
    const out = getOutput()
    if (!win || !out || out.isDestroyed()) return
    win.setBounds(out.getBounds())
  }
  // okno tylko wtedy, gdy jest rzutnik i są wezwania (poza tym nic nie wisi nad obrazem)
  function sync() {
    const out = getOutput()
    if (state.inPage) { toPage(state); if (win) close(); return }
    toPage({ ...state, calls: [] })
    if (!out || out.isDestroyed() || !out.isVisible() || !state.calls.length) {
      if (win && ready) { push(); setTimeout(() => { if (!state.calls.length) close() }, 700) } // nakładka znika płynnie
      return
    }
    if (!win) {
      win = new BrowserWindow({
        ...out.getBounds(), frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, show: false,
        title: 'Kościół Na Skale — wezwania z Kids Club', webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
      })
      win.setContentProtection(true) // poza przechwytywaniem obrazu (stream dostaje rzutnik bez nakładki)
      win.setIgnoreMouseEvents(true)
      win.setAlwaysOnTop(true, 'screen-saver', 1)
      win.webContents.once('did-finish-load', () => { ready = true; win?.showInactive(); push() })
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE))
      win.on('closed', () => { win = null; ready = false })
      if (!wired.has(out)) { wired.add(out); out.on('move', place); out.on('resize', place); out.once('closed', close) }
    } else { place(); push() }
  }
  return {
    set(s: KidsState) {
      const calls = Array.isArray(s?.calls) ? s.calls.slice(0, 12).map(c => ({ id: +c.id || 0, num: String(c.num || '').slice(0, 6), room: String(c.room || '').slice(0, 40) })).filter(c => c.num) : []
      state = { calls, pos: POS.includes(s?.pos) ? s.pos : 'top', inPage: !!s?.inPage }
      sync()
    },
    sync,
    close,
  }
}
