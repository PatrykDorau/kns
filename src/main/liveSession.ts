// Trwająca transmisja zapisana na dysku. Zamknięcie aplikacji (albo jej awaria) nie kończy transmisji na YouTube —
// po ponownym otwarciu Stream proponuje „Wznów” i nadaje dalej do tej samej. Zapis znika dopiero po „Zakończ”.
import fs from 'node:fs'

export interface LiveSession { broadcast: string, title: string, startedAt: number, at: number, sent: number, run: number, crash?: boolean }
// starszej nie proponujemy — to już nie to nabożeństwo
export const SESSION_MAX_MS = 8 * 3600e3
export const toSec = (t: string) => String(t || '').split(':').reduce((a, x) => a * 60 + (parseFloat(x) || 0), 0)

export function createSession(file: () => string, now = () => Date.now()) {
  let s: LiveSession | null = null, wrote = 0
  const save = () => { wrote = now(); try { if (s) fs.writeFileSync(file(), JSON.stringify(s)); else fs.rmSync(file(), { force: true }) } catch { /* brak miejsca — transmisja ważniejsza */ } }
  const read = (): LiveSession | null => { try { const x = JSON.parse(fs.readFileSync(file(), 'utf8')); return x?.broadcast ? x : null } catch { return null } }
  return {
    // ta sama transmisja (wznowienie) — czas nadany wcześniej się dolicza (rozdziały, raport)
    start(broadcast: string, title = '') {
      const old = read()
      s = old && old.broadcast === broadcast ? { ...old, sent: old.sent + old.run, run: 0, at: now(), crash: false }
        : { broadcast, title: String(title || ''), startedAt: now(), at: now(), sent: 0, run: 0 }
      save()
    },
    // postęp: co 5 s na dysk (po awarii wiadomo, ile poszło)
    beat(time: string) { if (!s) return; const t = toSec(time); if (t < s.run - 5) { s.sent += s.run; s.run = t /* FFmpeg od nowa po zerwanym łączu */ } else if (t > s.run) s.run = t; s.at = now(); if (now() - wrote > 5000) save() },
    // aplikacja się zamyka albo okno padło: zapis zostaje
    leave(crash = false) { if (s) { s.crash = crash; s.at = now(); save(); s = null } },
    clear() { s = null; save() },
    active: () => s,
    pending(): LiveSession | null { if (s) return null; const x = read(); return x && now() - x.at < SESSION_MAX_MS ? x : null },
  }
}
