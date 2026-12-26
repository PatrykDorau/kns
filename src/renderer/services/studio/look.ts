// Podgląd → wizja: zmiany (scena, pasek mówcy, okienko, materiały) najpierw na podglądzie, na wizję po „Na wizję”
// (z przenikaniem) — chyba że włączone „Od razu na wizję”.
import { itemById, settings } from '@/stores'
import type { Look } from '@/types'
import { CAM_SRC, SCENES, studio } from './state'
import { CD_DEFAULT, END_DEFAULT, LIFE_DEFAULT, QR_DEFAULT, bannerSet, lowerNow } from './cards'

// Bieżący wygląd plansz z ustawień (kopia) — wizja dostaje go przy „Na wizję”, podgląd zawsze rysuje z ustawień.
const copy = x => (x == null ? x : JSON.parse(JSON.stringify(x)))
export const liveStyles = () => ({ cd: { ...CD_DEFAULT, ...copy(settings.cdLook || {}) }, end: { ...END_DEFAULT, ...copy(settings.endLook || {}) }, life: { ...LIFE_DEFAULT, ...copy(settings.lifeLook || {}) } }) // plansze; nakładki działają od razu
// wygląd planszy liczy się tylko, gdy ta plansza jest na podglądzie albo na wizji — inaczej nie ma czego wysyłać
const sameStyles = (a, b) => {
  const x = a.styles || liveStyles(), y = b.styles || liveStyles(), shown = scene => a.scene === scene || b.scene === scene
  return (!shown('countdown') || JSON.stringify(x.cd) === JSON.stringify(y.cd)) && (!shown('end') || JSON.stringify(x.end) === JSON.stringify(y.end)) && (!shown('life') || JSON.stringify(x.life) === JSON.stringify(y.life))
}
// przejście na wizji: poprzedni wygląd znika przez pół sekundy
export const fade: { from: Look | null; at: number } = { from: null, at: 0 }
// koder natywny: okno „wizja” musi przeniknąć razem z pulpitem (wizjaLink.ts)
let fadeHook: (() => void) | null = null
export const setFadeHook = (f: (() => void) | null) => { fadeHook = f }
const snap = l => ({ ...l, pip: { ...l.pip }, mpos: { ...l.mpos }, pips: copy(l.pips || []), split: { ...(l.split || {}) }, styles: l.styles ? copy(l.styles) : l.styles })
const same = (a, b) => a.scene === b.scene && a.lowerThird === b.lowerThird && a.pip.corner === b.pip.corner && a.pip.size === b.pip.size && !!a.pip.on === !!b.pip.on
  && !!a.endOvl === !!b.endOvl && !!a.prayer === !!b.prayer && !!a.qr === !!b.qr && sameStyles(a, b) && a.media === b.media && a.omedia === b.omedia && a.ovl === b.ovl && a.mpos.corner === b.mpos.corner && a.mpos.size === b.mpos.size
  && JSON.stringify(a.pips || []) === JSON.stringify(b.pips || []) && (a.scene !== 'split' || JSON.stringify(a.split || null) === JSON.stringify(b.split || null))
// kod QR bez linku nie ma czego wysłać — nie liczy się jako zmiana
export const versePending = () => !!studio.preview.verse && JSON.stringify(studio.preview.verse) !== JSON.stringify(studio.program.verse || null)
export const differs = () => !same({ ...studio.preview, qr: studio.preview.qr && qrReady() }, studio.program) || bannerPending() || prayerPending() || lowerPending() || qrPending() || versePending()
// co zmieni „Na wizję” — do napisu na przycisku, żeby było wiadomo, co się wyśle
export function pendingWhat(): string[] {
  const p = studio.preview, g = studio.program, out: string[] = []
  const pick = (k: string) => JSON.stringify(p[k] || null) !== JSON.stringify(g[k] || null)
  if (p.scene !== g.scene) out.push('scena ' + (SCENES.find(s => s[0] === p.scene)?.[1] || p.scene))
  else if ((p.scene === 'media' && p.media !== g.media) || (p.scene === 'split' && pick('split'))) out.push('nowa zawartość')
  else if (!sameStyles(p, g)) out.push('wygląd planszy')
  const flag = (now: boolean, was: boolean, changed: boolean, name: string) => { if (now && (!was || changed)) out.push(name); else if (!now && was) out.push('bez: ' + name) }
  flag(!!p.lowerThird, !!g.lowerThird, lowerPending(), 'pasek mówcy')
  flag(!!p.verse, !!p.verse && !!g.verse, versePending(), 'werset')
  flag(!!p.prayer, !!g.prayer, prayerPending(), 'modlitwa')
  flag(!!p.endOvl, !!g.endOvl, bannerPending(), 'baner')
  flag(!!p.qr && qrReady(), !!g.qr, qrPending(), 'kod QR')
  if (pick('pips') || !!p.pip.on !== !!g.pip.on || (p.pip.on && pick('pip'))) out.push('okienka PIP')
  if (p.ovl !== g.ovl || (p.ovl !== 'off' && p.omedia !== g.omedia)) out.push(p.ovl === 'off' ? 'bez: napis na kadrze' : 'napis na kadrze')
  return out
}
// czy na tym wyglądzie widać kamerę (scena z kamerą, okno albo okienko z kamerą)
export const showsCamera = (l: Look) => ['camera', 'life'].includes(l.scene) || (l.scene === 'split' && [l.split?.a, l.split?.b].includes(CAM_SRC)) || !!l.pip?.on || (l.pips || []).some(p => p.src === CAM_SRC)
// co zrobić po każdym „Na wizję” (przebieg nabożeństwa: następny punkt, ujęcie, napisy)
export const takeHooks = new Set<() => void>()
export function toProgram(fn) {
  const before = snap(studio.program)
  fn(studio.program)
  if (studio.program.lowerThird && !before.lowerThird) studio.program.lowerAt = performance.now()
  if (!studio.program.lowerThird && before.lowerThird) studio.program.lowerOff = performance.now()
  // sam pasek mówcy wjeżdża/wyjeżdża — bez przenikania całego obrazu
  const swapped = JSON.stringify(before.banner?.list) !== JSON.stringify(studio.program.banner?.list) || JSON.stringify(before.prayerLook) !== JSON.stringify(studio.program.prayerLook) || JSON.stringify(before.verse || null) !== JSON.stringify(studio.program.verse || null) || JSON.stringify(before.qrLook || null) !== JSON.stringify(studio.program.qrLook || null)
  if (swapped || !same({ ...before, lowerThird: studio.program.lowerThird }, studio.program)) { fade.from = before; fade.at = performance.now(); fadeHook?.() }
}
// Zmiana idzie na podgląd; przy „Od razu na wizję” — też na wizję.
export function change(fn) {
  fn(studio.preview)
  if (studio.preview.lowerThird) studio.preview.lowerAt = studio.preview.lowerAt || performance.now()
  if (studio.direct) toProgram(fn)
}
export function setScene(id) { change(l => { l.scene = id }) }
// Domyślny wygląd sceny (nakładki, okienka, materiał, „Dwa okna”) — zapisany z podglądu; dwuklik na scenie daje go
// na podgląd (bez domyślnego — scena z obecnymi nakładkami podglądu). Napisy pieśni i werset — bez zmian.
const DEF_KEYS = ['lowerThird', 'endOvl', 'prayer', 'qr', 'pip', 'media', 'omedia', 'ovl', 'mpos', 'pips', 'split'] as const
export const sceneDefault = (id: string) => settings.sceneDefaults?.[id] || null
export function saveSceneDefault(id: string) {
  const p = studio.preview, d: Record<string, any> = {}
  for (const k of DEF_KEYS) d[k] = copy(p[k])
  settings.sceneDefaults = { ...(settings.sceneDefaults || {}), [id]: d }
}
export function clearSceneDefault(id: string) { const all = { ...(settings.sceneDefaults || {}) }; delete all[id]; settings.sceneDefaults = all }
// wygląd sceny do miniatury: domyślny albo obecny podgląd z tą sceną (kopia)
export const sceneLook = (id: string): Look => ({ ...copy(studio.preview), ...copy(sceneDefault(id) || {}), scene: id })
// dwuklik: scena z domyślnym wyglądem — na podgląd (na wizję tylko przyciskiem „Na wizję”)
export function goScene(id: string) {
  const d = sceneDefault(id)
  change(l => { if (d) Object.assign(l, copy(d)); l.scene = id; if (l.lowerThird) l.lowerAt = performance.now() })
}
// Nakładki i okienka PIP: włączenie i zmiany — na podgląd, na wizję jednym przyciskiem „Na wizję”; zdjęcie — od razu
// z wizji i podglądu. Wyjątek: napisy pieśni i „Teraz gra” (jeden przełącznik dla obu). Funkcje set…(true) — tylko przy
// „Od razu na wizję”.
function both(fn) { fn(studio.preview); toProgram(fn) }
// wyjazd tylko tam, gdzie pasek był — schowanie z samego podglądu nie gra animacji na wizji
const lt = v => l => { if (v) l.lowerAt = performance.now(); else if (l.lowerThird) l.lowerOff = performance.now(); l.lowerThird = v }
export function setLowerThird(v: boolean) {
  both(lt(v))
  if (v) { studio.program.lowerLook = lowerSet(); onAirPreset('lower') }
}
// pasek mówcy: wizja dostaje kopię z chwili wysłania
const lowerSet = () => JSON.parse(JSON.stringify(lowerNow()))
export const lowerPending = () => !!studio.program.lowerThird && JSON.stringify(studio.program.lowerLook || null) !== JSON.stringify(lowerSet())
// tylko podgląd — nakładka czeka na potwierdzenie (ustawienia widać pod paskiem nakładek)
export function previewOverlay(key: 'lowerThird' | 'prayer' | 'endOvl' | 'qr', v: boolean) { change(key === 'lowerThird' ? lt(v) : l => { l[key] = v }) }
export function clearPreviewMedia() { change(l => { l.ovl = 'off' }) }
// Werset: najpierw podgląd; live — od razu także na wizji (kolejny slajd fragmentu, który już tam jest).
export function setVerse(v: Look['verse'], live = false) { studio.preview.verse = v; if (live) toProgram(l => { l.verse = v }) }
export function verseToProgram() { const v = studio.preview.verse; if (v) { toProgram(l => { l.verse = v }); onAirPreset('verse') } }
export function verseOff() { toProgram(l => { l.verse = null }) }
export function toggleMusicTag() { const on = !studio.program.musicTag; studio.preview.musicTag = on; studio.program.musicTag = on }
export function toggleLyrics() { const on = !studio.program.lyricsOn; studio.preview.lyricsOn = on; studio.program.lyricsOn = on }
// modlitwa: wizja dostaje kopię napisów z chwili wysłania
const prayerSet = () => ({ textSize: settings.prayerTextSize, tx: settings.prayerTx, texts: settings.prayerTexts, ink: settings.prayerInk, outline: settings.prayerOutline, style: settings.prayerStyle, head: settings.prayerHead, text: settings.prayerText, sub: settings.prayerSub, link: settings.prayerLink, label: settings.prayerLinkLabel })
// który preset poszedł na wizję (kafelek „Na wizji”)
export const onAirPreset = (...kinds: string[]) => { for (const k of kinds) studio.airPreset[k] = settings.presetOn?.[k] || '' }
export function setPrayer(v: boolean) {
  studio.preview.prayer = v
  toProgram(l => { l.prayer = v; l.prayerLook = v ? prayerSet() : null })
  if (v) onAirPreset('prayer')
}
export const prayerPending = () => !!studio.program.prayer && JSON.stringify(studio.program.prayerLook || null) !== JSON.stringify(prayerSet())
// kod QR: wizja dostaje kopię z chwili wysłania; bez linku nie ma czego pokazać
const qrSet = () => copy({ ...QR_DEFAULT, ...(settings.qrLook || {}) })
export const qrReady = () => !!String(settings.qrLook?.link || '').trim()
export function setQr(v: boolean) {
  if (v && !qrReady()) { studio.preview.qr = true; return }
  studio.preview.qr = v
  toProgram(l => { l.qr = v; l.qrLook = v ? qrSet() : null })
  if (v) onAirPreset('qr')
}
export const qrPending = () => !!studio.program.qr && qrReady() && JSON.stringify(studio.program.qrLook || null) !== JSON.stringify(qrSet())
// baner: wizja dostaje kopię ustawień z chwili wysłania (kolejne zmiany — najpierw na podglądzie, potem bannerToProgram)
// „at”: kolejka na wizji zawsze rusza od pierwszego banera
const bannerCopy = () => ({ ...copy(bannerSet()), at: performance.now() })
export function setEndOverlay(v: boolean) { studio.preview.endOvl = v; toProgram(l => { l.endOvl = v; l.banner = v ? bannerCopy() : null }); if (v) onAirPreset('banner') }
export function bannerToProgram() { if (studio.program.endOvl) studio.program.banner = bannerCopy() }
// czy baner na wizji różni się od ustawień (zmiany czekają na podglądzie)
export const bannerPending = () => { const b = studio.program.banner; return !!studio.program.endOvl && JSON.stringify(b ? { list: b.list, sec: b.sec } : null) !== JSON.stringify(bannerSet()) }
// Okienka PIP (kilka naraz, na każdej scenie): dodanie i zmiany — na podgląd; „Na wizję” przy PIP-ach; usunięcie — od razu wszędzie
const CORNER_ORDER = ['br', 'tr', 'bl', 'tl']
export function addPip(src: string) {
  change(l => {
    const taken = new Set((l.pips || []).map(p => p.corner))
    l.pips = [...(l.pips || []), { id: Math.random().toString(36).slice(2, 9), src, corner: CORNER_ORDER.find(c => !taken.has(c)) || 'br', size: 'small' }]
  })
}
export function setPipBox(id: string, patch: Partial<{ src: string, corner: string, size: string }>) {
  change(l => {
    const list = (l.pips || []).map(p => ({ ...p })), me = list.find(p => p.id === id)
    if (!me) return
    // ten sam róg co inne okienko — zamieniają się miejscami
    if (patch.corner) { const other = list.find(p => p.id !== id && p.corner === patch.corner); if (other) other.corner = me.corner }
    Object.assign(me, patch)
    l.pips = list
  })
}
export function removePip(id: string) { both(l => { l.pips = (l.pips || []).filter(p => p.id !== id) }) }
export function pipsToProgram() { const p = copy(studio.preview.pips || []); toProgram(l => { l.pips = p }) }
export const pipsPending = () => JSON.stringify(studio.preview.pips || []) !== JSON.stringify(studio.program.pips || [])
// scena „Dwa okna”: lewe (a) i prawe (b) źródło
export function setSplit(patch: Partial<{ a: string, b: string }>) { change(l => { l.split = { ...(l.split || { a: '', b: '' }), ...patch } }) }
export function setPip(p) { if (p.on === false) both(l => { l.pip = { ...l.pip, on: false } }); else change(l => { l.pip = { ...l.pip, ...p } }) }
// PIP z podglądu na wizję (tylko PIP — reszta wizji bez zmian)
export function pipToProgram() { const p = { ...studio.preview.pip }; toProgram(l => { l.pip = p }) }
export function mediaPipToProgram() { const { omedia, ovl } = studio.preview, mpos = { ...studio.preview.mpos }; toProgram(l => { l.omedia = omedia; l.ovl = ovl; l.mpos = mpos }) }
// „Na wizję”: podgląd przechodzi na wizję (przenikanie), podgląd zostaje bez zmian.
// (napisy mają jeden przełącznik dla podglądu i wizji — „Na wizję” ich nie zmienia)
export function take() { const p = snap(studio.preview); toProgram(l => { Object.assign(l, { scene: p.scene, lowerThird: p.lowerThird, lowerLook: p.lowerThird ? lowerSet() : l.lowerLook, endOvl: p.endOvl, banner: p.endOvl ? bannerCopy() : null, prayer: p.prayer, prayerLook: p.prayer ? prayerSet() : null, qr: !!p.qr && qrReady(), qrLook: p.qr && qrReady() ? qrSet() : null, styles: studio.direct ? null : liveStyles(), pip: p.pip, media: p.media, omedia: p.omedia, ovl: p.ovl, mpos: p.mpos, pips: p.pips, split: p.split, verse: p.verse || l.verse }) }); onAirPreset('cd', 'end', 'life', 'banner', 'prayer', 'lower', 'qr'); if (p.verse) onAirPreset('verse'); for (const f of takeHooks) f() }
export function setDirect(v) { studio.direct = !!v; if (v) take(); else studio.program.styles = liveStyles() }
// Wygląd na start (zapamiętane okienko): ten sam na podglądzie i wizji.
export function initLook(pip) { for (const l of [studio.preview, studio.program]) l.pip = { ...l.pip, ...pip }; studio.program.styles = studio.direct ? null : liveStyles() }
// Wybór materiału — jak inne zmiany: najpierw podgląd, na wizję po „Na wizję”.
// „Na ekran”: scena Media z tym materiałem. „Nakładka”: ten materiał na kamerze/rzutniku (napis — na cały kadr, reszta — w rogu).
export function showMediaFull(id) { change(l => { l.media = id; l.scene = 'media' }) }
// live — napis na cały kadr od razu na wizji (po potwierdzeniu na pulpicie); bez — PIP w rogu na podgląd
export function showMediaOverlay(id, live = false) {
  const it = itemById(id), mode = it?.type === 'text' ? 'full' : 'corner'
  const fn = l => { l.omedia = id; l.ovl = mode }
  // ten sam materiał co scena „Media” — scena wraca na kamerę (inaczej nakładka nie miałaby sensu)
  const sameAsScene = l => l.scene === 'media' && l.media === id
  if (live) { fn(studio.preview); if (sameAsScene(studio.preview)) change(l => { l.scene = 'camera' }); toProgram(l => { fn(l); if (sameAsScene(l)) l.scene = 'camera' }) }
  else change(l => { fn(l); if (sameAsScene(l)) l.scene = 'camera' })
}
export function setOverlayMode(mode) { if (mode === 'off') both(l => { l.ovl = 'off' }); else change(l => { l.ovl = mode }) }
export function setMediaPos(p) { change(l => { l.mpos = { ...l.mpos, ...p } }) }
