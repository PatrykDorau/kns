// Podążanie za osobą: operator wskazuje osobę na obrazie kamery, a gimbal trzyma ją w kadrze. Tu są stan, bezpieczeństwo
// i zegar; kto jest kim i jak szybko jechać — followCore.ts; skąd obraz i wykrywanie — followSource.ts (podaje followIO).
// Kamera staje i podążanie się kończy, gdy: osoba zniknie, obraz przestanie płynąć, kamera wejdzie na wizję albo z niej zejdzie,
// gimbal się rozłączy albo zaśnie, ktoś ruszy kamerą ręcznie, kamera odjedzie za daleko (kable), wykrywanie nie nadąża albo
// procesor jest przeciążony (transmisja ma pierwszeństwo).
// Nigdy nie rusza samo: po każdym zatrzymaniu trzeba kliknąć „Wznów” (ta sama osoba) albo wskazać osobę.
import { reactive } from 'vue'
import { diagLog } from '@/services/diagLog'
import { settings } from '@/stores'
import { autoHook, gimbals, steer, steerStop, type Gimbal } from './index'
import { LOST_MS, Load, Pilot, Target, personAt, type Box, type Person } from './followCore'

// Obraz kamery tego gimbala. key — skąd (inny key = przełączona wizja); at — chwila klatki (performance.now)
export interface View { key: string, at: number }
export interface Found { people: Person[], cut: boolean, at: number, win?: Box | null } // win — przeszukany tylko ten wycinek
export const followIO = {
  view: (_g: Gimbal): View | string => 'Otwórz Stream, żeby zobaczyć obraz kamery', // tekst — dlaczego nie ma obrazu
  find: async (_g: Gimbal, _v: View, _near?: Box | null): Promise<Found> => ({ people: [], cut: false, at: 0 }), // cut — nagle zupełnie inny obraz; near — wystarczy wokół tego miejsca
  need: (_g: Gimbal, _on: boolean) => {}, // czy ktoś korzysta z obrazu tej kamery (otwiera i zamyka przejściówkę)
  cpu: (): { at: number, v: number } | null => null, // zajętość całego procesora (%), at — kiedy zmierzona
  now: () => performance.now(),
}

export interface Follow { open: boolean, phase: 'off' | 'track' | 'search', people: Person[], box: Box | null, text: string, none: string, bad: boolean, resume: boolean, ms: number, cpu: number } // text — co się stało (zostaje do następnego wskazania), none — dlaczego nie ma obrazu; cpu — zajętość procesora, gdy z jej powodu działa wolniej (0 — normalnie)
export const follows = reactive<Record<number, Follow>>({})
export const followOf = (g: Gimbal): Follow => { follows[g.key] ??= { open: false, phase: 'off', people: [], box: null, text: '', none: '', bad: false, resume: false, ms: 0, cpu: 0 }; return follows[g.key] }
export const following = (g: Gimbal) => !!follows[g.key] && follows[g.key].phase !== 'off'

export const FOVS = [['Szeroki', 55], ['Średni', 30], ['Ciasny', 14]] as const
export const fovOf = (g: Gimbal) => settings.gimbalFov?.[g.name] || 30
export function setFov(g: Gimbal, v: number) { settings.gimbalFov = { ...(settings.gimbalFov || {}), [g.name]: v }; const r = runs.get(g.key); if (r?.pilot) r.pilot = new Pilot(v, r.pilot.head) }

const STALE = 700, SLOW = 1500, RESUME_MS = 30000 // ms: obraz stoi, wykrywanie nie nadąża, jak długo działa „Wznów”
const FAR = { yaw: 80, pitch: 35 } // ° od miejsca startu — dalej ciągnęłyby się kable
interface Run { g: Gimbal, timer: any, busy: boolean, nextAt: number, view: string, found: number, target: Target | null, pilot: Pilot | null, idle: number, from: { yaw: number, pitch: number } | null, lostAt: number, wideAt: number, flip: boolean }
const runs = new Map<number, Run>()
function run(g: Gimbal): Run {
  let r = runs.get(g.key)
  if (!r) { r = { g, timer: null, busy: false, nextAt: 0, view: '', found: 0, target: null, pilot: null, idle: 0, from: null, lostAt: 0, wideAt: -1e9, flip: false }; runs.set(g.key, r) }
  if (!r.timer) { followIO.need(g, true); r.view = ''; r.found = followIO.now(); r.timer = setInterval(() => tick(r!), 100) }
  return r
}
function rest(r: Run) { // nikt nie patrzy i nic nie jedzie — koniec pracy
  if (!r.timer || following(r.g) || followOf(r.g).open) return
  clearInterval(r.timer); r.timer = null; followIO.need(r.g, false); followOf(r.g).people = []
}

export function openFollow(g: Gimbal, on: boolean) {
  const f = followOf(g)
  f.open = on
  if (on) { if (!following(g)) { f.text = ''; f.bad = false } run(g) } else { const r = runs.get(g.key); if (r) rest(r) }
}
// koniec podążania; bad — nie z woli operatora
export function stopFollow(g: Gimbal, why = '', bad = false, resume = false) {
  const f = followOf(g), r = runs.get(g.key)
  if (!following(g)) return
  steerStop(g)
  f.phase = 'off'; f.box = null; f.text = why; f.bad = bad; f.resume = resume && !!r?.target
  if (r) { r.pilot = null; r.lostAt = followIO.now(); if (!f.resume) r.target = null; rest(r) }
  diagLog('podążanie', 'koniec: ' + (why || 'wyłączone przez operatora'), { gimbal: g.name, klatkaMs: f.ms })
}
autoHook.taken = (g, why) => { if (following(g)) stopFollow(g, 'Zatrzymane: ' + why + '.', false, true) }

function begin(r: Run, target: Target, view: string) {
  const f = followOf(r.g)
  r.target = target; r.pilot = new Pilot(fovOf(r.g), target.box.y); r.view = view; r.idle = 0
  r.from = r.g.pose ? { yaw: r.g.pose.yaw, pitch: r.g.pose.pitch } : null
  r.found = followIO.now(); r.nextAt = 0 // pierwszy pomiar od razu
  Object.assign(f, { phase: 'track', box: { ...target.box }, text: '', bad: false, resume: false })
  diagLog('podążanie', 'start', { gimbal: r.g.name, obraz: view, kat: fovOf(r.g) })
}
const load = new Load()
const busyCpu = () => load.over ? 'Procesor jest zajęty w ' + load.avg + '%. Podążanie zaczeka, żeby transmisja się nie zacięła.' : ''
const ready = (g: Gimbal) => g.state !== 'on' ? 'Gimbal nie jest połączony' : g.asleep ? 'Gimbal śpi' : ''
// klik w obraz kamery: x, y — ułamki kadru; false — nikogo tam nie ma
export function pickFollow(g: Gimbal, x: number, y: number) {
  const f = followOf(g), r = run(g), p = personAt(f.people, x, y), v = followIO.view(g), no = ready(g) || busyCpu() || (typeof v === 'string' ? v : p ? '' : 'Nie widzę tu osoby. Kliknij w ramkę wokół osoby.')
  if (no || !p || typeof v === 'string') { if (!following(g)) { f.text = no; f.bad = true } return false }
  if (following(g)) steerStop(g) // wskazana inna osoba w trakcie
  begin(r, new Target(p, followIO.now()), v.key)
  return true
}
// Klik operatora: w ramkę albo w samą osobę — gdy w całym kadrze model jej nie zauważył, szuka jeszcze raz z bliska wokół kliknięcia
export async function clickFollow(g: Gimbal, x: number, y: number) {
  const f = followOf(g), v = followIO.view(g)
  if (personAt(f.people, x, y) || typeof v === 'string' || ready(g) || busyCpu()) return pickFollow(g, x, y)
  const was = following(g)
  if (!was) { f.text = 'Szukam osoby w tym miejscu…'; f.bad = false }
  const s = await followIO.find(g, v, { x: x - .1, y: y - .3, w: .2, h: .6 }).catch(() => null), p = s && personAt(s.people, x, y), n = followIO.view(g)
  if (following(g) !== was || typeof n === 'string' || n.key !== v.key) { if (!following(g) && f.text.startsWith('Szukam osoby w')) f.text = ''; return false } // w międzyczasie coś się zmieniło
  if (p) f.people = [...f.people, p]
  return pickFollow(g, x, y)
}
// „Wznów”: ta sama osoba co przed zatrzymaniem — musi być teraz widoczna i podobna, inaczej trzeba ją wskazać
export async function resumeFollow(g: Gimbal) {
  const f = followOf(g), r = run(g), t = r.target
  const fail = (s: string) => { f.text = s; f.bad = true; f.resume = false; f.open = true; r.target = null; return false }
  const no = ready(g) || busyCpu(), end = followIO.now() + 5000
  let v = followIO.view(g)
  // kamera zeszła z wizji: przejściówka multiview otwiera się chwilę
  while (!no && typeof v === 'string' && v.startsWith('Czekam') && followIO.now() < end) { f.text = v; f.bad = false; await new Promise(ok => setTimeout(ok, 100)); v = followIO.view(g) }
  if (following(g)) return false
  if (no || typeof v === 'string') { f.text = no || v as string; f.bad = true; rest(r); return false }
  if (!t || followIO.now() - r.lostAt > RESUME_MS) return fail('Wskaż osobę na obrazie.')
  f.text = 'Szukam tej samej osoby…'; f.bad = false
  let near = false
  for (const till = followIO.now() + 1500; followIO.now() < till; near = !near) { // pierwsza klatka nowego obrazu bywa jeszcze pusta
    const seen = await followIO.find(g, v, near ? t.box : null).catch(() => null)
    if (following(g) || r.target !== t) return false // w międzyczasie wskazano kogoś innego
    const w = followIO.view(g)
    if (typeof w === 'string' || w.key !== v.key || ready(g) || load.over) break
    if (seen && t.find(seen.people, followIO.now())) { f.people = seen.people; begin(r, t, v.key); return true }
    await new Promise(ok => setTimeout(ok, 100))
  }
  return fail('Nie widzę tej samej osoby. Wskaż ją na obrazie.')
}

function tick(r: Run) {
  if (!gimbals.some(x => x.key === r.g.key)) { followOf(r.g).open = false; stopFollow(r.g); rest(r); return } // gimbal usunięty z listy
  const g = r.g, f = followOf(g), now = followIO.now(), on = following(g), v = followIO.view(g)
  const c = followIO.cpu(); if (c) load.add(c.at, c.v)
  f.cpu = load.slow ? load.avg : 0
  if (on) {
    // najpierw bezpieczeństwo, potem ruch
    const no = ready(g)
    if (no) return stopFollow(g, 'Zatrzymane: ' + (g.state !== 'on' ? 'gimbal się rozłączył' : 'gimbal śpi') + '.', true, true)
    if (load.over) return stopFollow(g, 'Zatrzymane: procesor jest zajęty w ' + load.avg + '%, a transmisja jest ważniejsza.', true, true)
    if (typeof v === 'string') return stopFollow(g, 'Zatrzymane: ' + (v.startsWith('Czekam') && r.view === 'wizja' ? 'kamera zeszła z wizji.' : v[0].toLowerCase() + v.slice(1) + '.'), true, true)
    if (v.key !== r.view) return stopFollow(g, 'Zatrzymane: zmieniła się wizja.', true, true)
    if (now - v.at > STALE) return stopFollow(g, 'Zatrzymane: obraz kamery przestał płynąć.', true, true)
    if (now - r.target!.seen > LOST_MS) return stopFollow(g, 'Zatrzymane: nie widzę już tej osoby. Wskaż ją jeszcze raz.', true)
    if (now - r.found > SLOW) return stopFollow(g, 'Zatrzymane: komputer nie nadąża z rozpoznawaniem obrazu.', true, true)
    const go = r.pilot!.travel, p = g.pose, d = p && r.from ? { yaw: p.yaw - r.from.yaw, pitch: p.pitch - r.from.pitch } : go
    if (Math.max(Math.abs(d.yaw), Math.abs(go.yaw)) > FAR.yaw || Math.max(Math.abs(d.pitch), Math.abs(go.pitch)) > FAR.pitch) return stopFollow(g, 'Zatrzymane: kamera obróciła się za daleko od miejsca startu (kable).', true)
    const s = r.pilot!.step(now)
    r.idle = s.yaw || s.pitch ? 0 : r.idle + 1
    if (r.idle < 5) steer(g, s.yaw * 10, s.pitch * 10); else steerStop(g) // osoba w martwej strefie — gimbal ma spokój; jednostka to 0,1°/s
  }
  f.none = typeof v === 'string' ? v : busyCpu()
  if (f.none) { f.people = []; return } // przeciążony procesor: także bez szukania osób do wskazania
  if (typeof v === 'string') return
  if (r.busy || now < r.nextAt || now - v.at > STALE) return
  look(r, v)
}
async function look(r: Run, v: View) {
  const g = r.g, f = followOf(g), t0 = followIO.now()
  r.busy = true
  // Śledzoną osobę szukamy tylko wokół miejsca, gdzie powinna być. Cały kadr: gdy jej tam nie ma, a przy otwartym obrazie co sekundę (ramki innych osób).
  // Zgubioną — na zmianę cały kadr i wycinek (model widzi wtedy osobę w innej skali).
  const lost = f.phase === 'search', tg0 = following(g) && (lost ? !(r.flip = !r.flip) : !f.open || t0 - r.wideAt < 1000) ? r.target : null, by = tg0 && r.pilot!.shift(tg0.seen, t0)
  const near = tg0 && by && (lost || r.wideAt > -1e9) ? { ...tg0.box, x: tg0.box.x + by.x, y: tg0.box.y + by.y } : null
  try {
    if (!near) r.wideAt = t0
    const s = await followIO.find(g, v, near), now = followIO.now(), w = followIO.view(g)
    f.ms = Math.round(now - t0)
    // jak często: w ruchu do 6 razy na sekundę, gdy osoba stoi — 3, przy samym wybieraniu — 2; na słabszym komputerze rzadziej; zajęty procesor (load.slow) — dwa razy rzadziej
    const k = load.slow ? 2 : 1
    r.nextAt = t0 + Math.max(k * (following(g) ? r.idle >= 5 ? 300 : 160 : 500), Math.min(700, f.ms * 2.5 * k)) // najwyżej 40% jednego rdzenia
    if (typeof w === 'string' || w.key !== v.key) { f.people = []; return } // obraz już nie z tej kamery
    if (!following(g)) { f.people = s.people; return }
    if (v.key !== r.view) return
    r.found = now
    if (s.cut) return stopFollow(g, 'Zatrzymane: obraz nagle się zmienił (przełączona kamera albo światło).', true, true)
    const tg = r.target!, p = tg.find(s.people, s.at, r.pilot!.shift(tg.seen, s.at)), q = s.win
    if (near && !p) { if (!lost) { r.wideAt = -1e9; r.nextAt = now } return } // nie ma jej w wycinku — od razu cały kadr
    f.people = q ? [...s.people, ...f.people.filter(o => { const x = o.x + o.w / 2, y = o.y + o.h / 2; return x < q.x || x > q.x + q.w || y < q.y || y > q.y + q.h })] : s.people
    f.phase = p ? 'track' : 'search'; f.box = p ? { x: p.x, y: p.y, w: p.w, h: p.h } : null
    if (p) r.pilot!.measure(s.at, p)
  } catch (e: any) {
    r.nextAt = followIO.now() + 1000
    diagLog('podążanie', 'wykrywanie: ' + (e?.message || e))
    if (following(g)) stopFollow(g, 'Zatrzymane: rozpoznawanie osób nie działa.', true)
    else { f.text = 'Rozpoznawanie osób nie działa: ' + (e?.message || e); f.bad = true }
  } finally { r.busy = false }
}
