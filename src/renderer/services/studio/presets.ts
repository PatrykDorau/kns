// Presety plansz i nakładek (Odliczanie, Koniec, Baner, Modlitwa): tworzone w zakładce „Przygotowanie”, w „Studio” tylko
// wybierane. Wybrany preset trafia do ustawień, z których rysuje podgląd — na wizję idzie dopiero przyciskiem „Na wizję”.
import { settings, uid } from '@/stores'
import type { Preset, PresetKind } from '@/types'
import { BANNER_DEFAULT, CD_DEFAULT, END_DEFAULT, LIFE_DEFAULT, LOWER_DEFAULT, QR_DEFAULT, VERSE_DEFAULT, prayerLook } from './cards'
import { H, W, studio } from './state'
import { PALETTES } from './clean'
import { onAirPreset, previewOverlay, setEndOverlay, setLowerThird, setPrayer, setPresetHook, setQr, verseToProgram } from './look'
import { drawPreset } from './scenes'

export const PRESET_KINDS: [PresetKind, string, string][] = [
  ['cd', 'Odliczanie', 'Plansza przed nabożeństwem'],
  ['end', 'Koniec', 'Plansza po nabożeństwie'],
  ['life', 'Życie kościoła', 'Kamera w ramce z ogłoszeniami'],
  ['banner', 'Baner', 'Napis i kod QR na obrazie'],
  ['prayer', 'Modlitwa', 'Spokojny napis na czas modlitwy'],
  ['lower', 'Pasek mówcy', 'Imię i podpis u dołu obrazu'],
  ['verse', 'Werset', 'Fragment Biblii na obrazie'],
  ['qr', 'Kod QR', 'Własny link do zeskanowania telefonem'],
]
const copy = x => JSON.parse(JSON.stringify(x))
const BLANK_PRAYER = { style: 'rock', head: 'CZAS MODLITWY', text: 'Zachęcamy do modlitwy', sub: '', link: '', label: 'Prośby modlitewne' }

// bieżący wygląd z ustawień (nowy preset, przeniesienie dotychczasowych ustawień)
function readLook(kind: PresetKind) {
  if (kind === 'cd') return copy({ ...CD_DEFAULT, ...(settings.cdLook || {}) })
  if (kind === 'end') return copy({ ...END_DEFAULT, ...(settings.endLook || {}) })
  if (kind === 'life') return copy({ ...LIFE_DEFAULT, ...(settings.lifeLook || {}) })
  if (kind === 'lower') return copy({ ...LOWER_DEFAULT, ...(settings.lowerLook || {}) })
  if (kind === 'prayer') return copy({ ...BLANK_PRAYER, ...copy(prayerLook()) })
  if (kind === 'qr') return copy({ ...QR_DEFAULT, ...(settings.qrLook || {}) })
  if (kind === 'verse') return copy({ ...VERSE_DEFAULT, ...(settings.verseLook || {}) })
  return { banner: copy({ ...BANNER_DEFAULT, ...(settings.banner || {}) }), queue: [], cycle: false, sec: 10 }
}
function writeLook(kind: PresetKind, data) {
  const d = copy(data)
  if (kind === 'cd') settings.cdLook = { ...CD_DEFAULT, ...d }
  else if (kind === 'end') settings.endLook = { ...END_DEFAULT, ...d }
  else if (kind === 'life') settings.lifeLook = { ...LIFE_DEFAULT, ...d }
  else if (kind === 'lower') settings.lowerLook = { ...LOWER_DEFAULT, ...d }
  else if (kind === 'qr') settings.qrLook = { ...QR_DEFAULT, ...d }
  else if (kind === 'verse') settings.verseLook = { ...VERSE_DEFAULT, ...d }
  else if (kind === 'prayer') Object.assign(settings, { prayerInk: d.ink, prayerOutline: d.outline, prayerStyle: d.style, prayerHead: d.head, prayerText: d.text, prayerSub: d.sub, prayerLink: d.link, prayerLinkLabel: d.label, prayerTextSize: d.textSize, prayerTx: d.tx, prayerTexts: d.texts })
  else Object.assign(settings, { banner: { ...BANNER_DEFAULT, ...d.banner }, bannerQueue: d.queue, bannerCycle: d.cycle, bannerSec: d.sec })
}

// Gotowe presety: namalowana góra z kreską, chropowate napisy.
const starter = (kind: PresetKind, name: string, desc: string, data): Preset => ({ id: uid(), kind, name, desc, data })
const banner = (title: string, sub: string, qr: string) => ({ banner: { ...BANNER_DEFAULT, title, sub, qr }, queue: [], cycle: false, sec: 10 })
const STARTERS = (): Preset[] => [
  starter('end', 'Podziękowanie', 'Napis i kody QR', { ...END_DEFAULT }),
  starter('banner', 'Podziękowanie', 'YouTube i Spotify', banner('Dziękujemy, że byliście z nami!', BANNER_DEFAULT.sub, 'all')),
  starter('banner', 'YouTube', 'Zaproszenie na kanał', banner('Subskrybuj nasz kanał', 'Kazania i transmisje co tydzień', 'youtube')),
  starter('banner', 'Podcast', 'Kazania na Spotify', banner('Słuchaj kazań w drodze', 'Kazania jako podcast na Spotify', 'spotify')),
  starter('prayer', 'Modlitwa', 'Czas modlitwy', { ...BLANK_PRAYER }),
  starter('lower', 'Z nabożeństwa', 'Mówca i kazanie z planu', { ...LOWER_DEFAULT }),
]
// Czyste presety: kremowe plansze z elegancką typografią i linią gór
const CLEAN_STARTERS = (): Preset[] => [
  starter('cd', 'Krem', 'Czysto, niebieska typografia', { ...CD_DEFAULT, accent: '#1a2a9a', bg: 'krem', layout: 'edit', title: 'Zaczynamy za', done: 'Zaraz zaczynamy' }),
  starter('cd', 'Piasek', 'Czysto, ciepłe kolory', { ...CD_DEFAULT, accent: '#e8525f', bg: 'piasek', layout: 'edit', title: 'Zaczynamy za', done: 'Zaraz zaczynamy' }),
  starter('end', 'Krem', 'Czysto, kody QR obok', { ...END_DEFAULT, bg: 'krem', layout: 'edit', title: 'Dziękujemy, że byliście z nami' }),
  starter('end', 'Piasek', 'Czysto, ciepłe kolory', { ...END_DEFAULT, bg: 'piasek', layout: 'edit', title: 'Do zobaczenia' }),
  starter('banner', 'Jasny', 'Kremowy pas', { banner: { ...BANNER_DEFAULT, style: 'edit', color: '#1a2a9a' }, queue: [], cycle: false, sec: 10 }),
  starter('prayer', 'Jasna', 'Kremowy pas', { ...BLANK_PRAYER, style: 'edit' }),
  starter('lower', 'Jasny', 'Kremowa plakietka', { ...LOWER_DEFAULT, style: 'edit' }),
]
const LIGHT_STARTERS = (): Preset[] => [
  starter('cd', 'Łuk', 'Góry w łuku, zegar w szeryfie', { ...CD_DEFAULT, layout: 'arch', bg: 'krem', ink: '#2f4436', accent: '#b5653a', title: 'Zaczynamy za', done: 'Zaraz zaczynamy', sub: '{kazanie}', photo: '' }),
  starter('cd', 'Oś czasu', 'Szałwia, kropka idzie do startu', { ...CD_DEFAULT, layout: 'line', bg: 'szalwia', ink: '#2f4436', accent: '#2f4436', title: 'Nabożeństwo zaczniemy za', done: 'Zaraz zaczynamy', sub: '' }),
  starter('end', 'Zaproszenie', 'Karta z podwójną ramką', { ...END_DEFAULT, layout: 'invite', bg: 'krem', ink: '', accent: '', brand: 'Dziękujemy, że byliście z nami', title: 'Do zobaczenia', sub: '{nabożeństwo}' }),
  starter('end', 'Jasny panel', 'Napis z lewej, kody w panelu', { ...END_DEFAULT, layout: 'panel', bg: 'krem', ink: '#1a2a9a', accent: '#b5653a', title: 'Do zobaczenia', sub: '{nabożeństwo}' }),
  starter('banner', 'Wstążka', 'Jasna kapsuła, kod w kółku', { banner: { ...BANNER_DEFAULT, style: 'ribbon', title: 'Subskrybuj nasz kanał', sub: '', note: '{opis kodu}', qr: 'youtube' }, queue: [], cycle: false, sec: 10 }),
  starter('prayer', 'Światło', 'Przygaszony obraz, napis na środku', { ...BLANK_PRAYER, style: 'glow', text: 'Módlmy się razem' }),
  starter('lower', 'Podpis', 'Bez paska, imię w szeryfie', { ...LOWER_DEFAULT, style: 'sign', color: '#e3b26b' }),
  starter('verse', 'Cytat', 'Tekst na obrazie z cudzysłowem', { ...VERSE_DEFAULT, place: 'quote' }),
]
const QR_STARTERS = (): Preset[] => [
  starter('qr', 'Karta w rogu', 'Biała karta z kodem', { ...QR_DEFAULT }),
  starter('qr', 'Plakietka', 'Kod i napis obok siebie', { ...QR_DEFAULT, style: 'plate', place: 'bl' }),
  starter('qr', 'Duży kod', 'Na środku, obraz przygaszony', { ...QR_DEFAULT, style: 'full' }),
]
// Kod „wsparcie” usunięty z wyboru: BLIK na telefon nie ma kodu QR. Baner zostaje bez kodu, a numer BLIK — jako dopisek.
function noBank(b, phone: string) {
  if (b?.qr !== 'bank') return
  b.qr = 'none'
  if ('note' in b && (!b.note || b.note.includes('{opis kodu}')) && phone) b.note = 'BLIK na numer ' + phone
}
// Stare presety: puste pola znaczyły „z nabożeństwa” — teraz pusto znaczy pusto, więc dostają wpisane pola.
function upgrade(p: Preset) {
  const d = p.data, empty = (o, k, v) => { if (!o[k]) o[k] = v }
  if (p.kind === 'end') empty(d, 'sub', END_DEFAULT.sub)
  if (p.kind === 'lower') { empty(d, 'name', LOWER_DEFAULT.name); empty(d, 'sub', LOWER_DEFAULT.sub) }
  if (p.kind === 'prayer') { empty(d, 'head', BLANK_PRAYER.head); empty(d, 'text', BLANK_PRAYER.text); empty(d, 'label', BLANK_PRAYER.label) }
  if (p.kind === 'banner') for (const b of [d.banner, ...(d.queue || [])]) { empty(b, 'sub', BANNER_DEFAULT.sub); empty(b, 'note', '{opis kodu}') }
}
// Dotychczasowe ustawienia stają się presetami — nic nie ginie; do tego gotowe, żeby Studio od razu miało co pokazać.
function keepOld() {
  const had = { cd: settings.cdLook, end: settings.endLook, banner: settings.banner, prayer: settings.prayerText, lower: settings.lowerLook }
  for (const [kind] of PRESET_KINDS) {
    if (!had[kind] || settings.studioPresets.some(p => p.kind === kind)) continue
    settings.studioPresets.push({ id: uid(), kind, name: 'Mój wygląd', desc: '', data: readLook(kind) })
    if (kind === 'banner' && settings.bannerQueue?.length) settings.studioPresets.push({ id: uid(), kind, name: 'Kolejka banerów', desc: 'Banery w kółko', data: { ...readLook(kind), queue: copy(settings.bannerQueue), cycle: !!settings.bannerCycle, sec: +settings.bannerSec || 10 } })
  }
}
export function ensurePresets() {
  if (!settings.studioPresets) settings.studioPresets = []
  if (!settings.presetOn) settings.presetOn = {}
  if ((settings.presetsV || 0) < 2) {
    settings.presetsV = 2
    keepOld()
    settings.studioPresets.forEach(upgrade)
    const fresh = STARTERS()
    settings.studioPresets.unshift(...fresh)
    for (const p of fresh) if (fresh.find(x => x.kind === p.kind) === p) { settings.presetOn[p.kind] = p.id; writeLook(p.kind, p.data) }
  }
  if (settings.presetsV < 3) { settings.presetsV = 3; settings.studioPresets.push(...CLEAN_STARTERS()) }
  if (settings.presetsV < 5) for (const p of settings.studioPresets) if (p.name === 'Czysty' && p.kind !== 'cd' && p.kind !== 'end') p.name = p.kind === 'prayer' ? 'Jasna' : 'Jasny' // dawna nazwa gotowych presetów
  if (settings.presetsV < 4) {
    settings.presetsV = 4
    const frames = [starter('life', 'Krem', 'Jasna, czysta ramka', { ...LIFE_DEFAULT, bg: 'krem' })]
    settings.studioPresets.push(...frames)
    settings.presetOn[frames[0].kind] = frames[0].id; writeLook('life', frames[0].data)
  }
  // jasne plansze dostają dobrane kolory zamiast domyślnego pomarańczowego zegara
  if (settings.presetsV < 6) for (const p of settings.studioPresets) if (['krem', 'piasek', 'czern'].includes(p.data?.bg) && (!p.data.accent || p.data.accent === CD_DEFAULT.accent)) { p.data.ink = p.data.ink || ''; p.data.accent = PALETTES[p.data.bg][0][1] }

  if ((settings.presetsV || 0) < 8) {
    const verses = [starter('verse', 'Na dole', '1–2 wersety na pasie', { ...VERSE_DEFAULT }), starter('verse', 'Z boku', 'Kilka wersetów z prawej', { ...VERSE_DEFAULT, place: 'right' }), starter('verse', 'Okienko', 'Kamera i werset na kremie', { ...VERSE_DEFAULT, place: 'window' })]
    settings.studioPresets.push(...verses)
    settings.presetOn[verses[0].kind] = verses[0].id; writeLook('verse', verses[0].data)
  }
  // tło „Góra” (Szczyt, Świt, Noc, Żar, Czerń) usunięte: gotowe presety na nim znikają, własne przechodzą na Krem
  if ((settings.presetsV || 0) < 9) {
    const PEAK = ['szczyt', 'swit', 'noc', 'zar', 'czern'], BUILT = ['Szczyt', 'Noc', 'Świt', 'Żar', 'Dymek', 'Uwielbienie', 'Okienko na górze']
    settings.studioPresets = settings.studioPresets.filter(p => !(PEAK.includes(p.data?.bg) && BUILT.includes(p.name)))
    const toKrem = d => { if (!d || !PEAK.includes(d.bg)) return; d.bg = 'krem'; [d.ink, d.accent] = PALETTES.krem[0]; if (d.layout === 'rock') d.layout = 'edit' }
    for (const p of settings.studioPresets) toKrem(p.data)
    for (const k of ['cdLook', 'endLook', 'lifeLook', 'verseLook']) toKrem(settings[k])
    for (const [kind] of PRESET_KINDS) if (settings.presetOn[kind] && !settings.studioPresets.some(p => p.id === settings.presetOn[kind])) {
      const first = settings.studioPresets.find(p => p.kind === kind)
      if (first) { settings.presetOn[kind] = first.id; writeLook(kind, first.data) } else delete settings.presetOn[kind]
    }
  }
  // lekkie układy: szeryf, cienkie linie, stonowane kolory (Łuk, Oś czasu, Zaproszenie, Jasny panel, Wstążka, Światło, Podpis, Cytat, Kolumna)
  if ((settings.presetsV || 0) < 10) settings.studioPresets.push(...LIGHT_STARTERS())
  if ((settings.presetsV || 0) < 11) {
    // „Zamiast ogłoszeń” było wspólne dla wszystkich presetów sceny — przenosimy do włączonego presetu (i bieżącej planszy)
    const by = { ...(settings.annSourceBy || {}) }
    for (const [k, kind, look] of [['countdown', 'cd', 'cdLook'], ['life', 'life', 'lifeLook']] as const) {
      if (!(k in by)) continue
      const v = by[k] || ''
      delete by[k]
      if (v === (settings.annSource || '')) continue
      const val = v || 'app', on = settings.studioPresets.find(p => p.id === settings.presetOn?.[kind])
      if (on) on.data.annSrc = val
      settings[look] = { ...(settings[look] || {}), annSrc: val }
    }
    settings.annSourceBy = by
  }
  if ((settings.presetsV || 0) < 12) settings.studioPresets.push(...QR_STARTERS())
  // zawsze (nie raz): stare wyglądy mogą przyjść z innego komputera
  const phone = String(settings.donatePhone || '').trim()
  for (const p of settings.studioPresets) { if (p.kind === 'banner') for (const b of [p.data.banner, ...(p.data.queue || [])]) noBank(b, phone); if (p.kind === 'life') noBank(p.data, '') }
  for (const b of [settings.banner, ...(settings.bannerQueue || [])]) noBank(b, phone)
  noBank(settings.lifeLook, '')
  if ((settings.presetsV || 0) < 13) {
    // usunięte układy (Mocny napis i Dzielony w Odliczaniu, Mocny napis, Karta z kafelkami / Napis obok kodów / Duży napis w Końcu,
    // Ramka i Kolumna w Życiu kościoła, Ciemny pas i Ramka w banerze) — zapisane wyglądy dostają najbliższy, który został
    const GONE = { cd: { rock: 'edit', split: 'edit' }, end: { rock: 'edit', cards: 'edit', side: 'edit', center: 'edit' }, life: { frame: 'side', column: 'side' } }
    const fix = (kind: string, d) => { const to = d && GONE[kind]?.[d.layout]; if (to) d.layout = to }
    const fixB = b => { if (b && (b.style === 'rock' || b.style === 'frame')) b.style = 'band' }
    settings.studioPresets = settings.studioPresets.filter(p => {
      if (p.kind === 'life' && p.name === 'Kolumna' && p.data?.layout === 'column') { if (settings.presetOn?.life === p.id) settings.presetOn = { ...settings.presetOn, life: '' }; return false }
      return true
    })
    for (const p of settings.studioPresets) { fix(p.kind, p.data); if (p.kind === 'banner') for (const b of [p.data?.banner, ...(p.data?.queue || [])]) fixB(b) }
    fix('cd', settings.cdLook); fix('end', settings.endLook); fix('life', settings.lifeLook)
    for (const b of [settings.banner, ...(settings.bannerQueue || [])]) fixB(b)
  }
  settings.presetsV = 13
  // każdy rodzaj ma wybrany preset (np. po usunięciu gotowych) — najlepiej „Krem”, inaczej pierwszy
  for (const [kind] of PRESET_KINDS) if (!settings.presetOn[kind] || !settings.studioPresets.some(p => p.id === settings.presetOn[kind])) {
    const pick = settings.studioPresets.find(p => p.kind === kind && p.name === 'Krem') || settings.studioPresets.find(p => p.kind === kind)
    if (pick) { settings.presetOn[kind] = pick.id; writeLook(kind, pick.data) }
  }
}
export const presetsOf = (kind: PresetKind) => (settings.studioPresets || []).filter(p => p.kind === kind)
export const blankPreset = (kind: PresetKind): Preset => ({
  id: uid(), kind, name: 'Nowy preset', desc: '',
  data: kind === 'cd' ? { ...CD_DEFAULT } : kind === 'end' ? { ...END_DEFAULT } : kind === 'prayer' ? { ...BLANK_PRAYER } : kind === 'lower' ? { ...LOWER_DEFAULT } : kind === 'verse' ? { ...VERSE_DEFAULT } : kind === 'qr' ? { ...QR_DEFAULT } : kind === 'life' ? { ...LIFE_DEFAULT } : { banner: { ...BANNER_DEFAULT }, queue: [], cycle: false, sec: 10 },
})

// Studio: kliknięty preset — na podgląd (przy „Od razu na wizję” — też na wizję)
export function pickPreset(p: Preset) {
  // inny wygląd kodu QR: wpisany link i napis jadą za nim
  if (p.kind === 'qr' && !p.data.link && settings.qrLook?.link) Object.assign(p.data, { link: settings.qrLook.link, title: settings.qrLook.title, sub: settings.qrLook.sub })
  writeLook(p.kind, p.data)
  if (p.kind === 'banner') studio.bannerPv = 0
  settings.presetOn = { ...settings.presetOn, [p.kind]: p.id }
  if (p.kind === 'banner') previewOverlay('endOvl', true)
  if (p.kind === 'prayer') previewOverlay('prayer', true)
  if (p.kind === 'lower') previewOverlay('lowerThird', true)
  if (p.kind === 'qr') studio.preview.qr = true
  if (studio.direct) { sendOverlay(p.kind); onAirPreset(p.kind) }
}
// Punkt przebiegu: plansza z wybranym presetem i własną zawartością w miejscu ogłoszeń. Preset zostaje bez zmian —
// różnica siedzi tylko w bieżącym wyglądzie (runStep), a zwykły wybór sceny albo presetu ją zdejmuje.
export const BOARD: Record<string, 'cd' | 'end' | 'life'> = { countdown: 'cd', end: 'end', life: 'life' }
const LOOK_KEY = { cd: 'cdLook', end: 'endLook', life: 'lifeLook' } as const
export function boardForStep(scene: string, id = '', own?: { annSrc?: string, annOnly?: string[] }) {
  const kind = BOARD[scene]
  if (!kind) return
  const p = (settings.studioPresets || []).find(x => x.kind === kind && x.id === (id || settings.presetOn?.[kind]))
  if (p) { writeLook(kind, p.data); settings.presetOn = { ...settings.presetOn, [kind]: p.id } }
  if (own) settings[LOOK_KEY[kind]] = { ...settings[LOOK_KEY[kind]], ...own, runStep: true }
}
export function dropStepBoard(scene: string) { const kind = BOARD[scene]; if (kind && settings[LOOK_KEY[kind]]?.runStep) { const { annOnly, annSrc, runStep, ...rest } = settings[LOOK_KEY[kind]]; settings[LOOK_KEY[kind]] = rest; boardForStep(scene) } }
export function stepBanner(d: number) { studio.bannerPv += d }
// nakładka na wizję — sama, reszta wizji bez zmian
export function sendOverlay(kind: PresetKind) {
  if (kind === 'banner') setEndOverlay(true)
  if (kind === 'prayer') setPrayer(true)
  if (kind === 'lower') setLowerThird(true)
  if (kind === 'verse') verseToProgram()
  if (kind === 'qr') setQr(true)
}
// Przygotowanie: zmiany wybranego presetu od razu widać na podglądzie w Studio (wizja stoi na swojej kopii)
export function presetEdited(p: Preset) { if (settings.presetOn?.[p.kind] === p.id && !studio.direct) writeLook(p.kind, p.data) }
// Kod QR w Studio: link i napis wpisane pod przyciskiem — od razu na podgląd (wizja ma swoją kopię)
export function qrEdited(p: Preset) { if (settings.presetOn?.qr === p.id) writeLook('qr', p.data) }
export function dropPreset(p: Preset) {
  settings.studioPresets = settings.studioPresets.filter(x => x.id !== p.id)
  if (settings.presetOn?.[p.kind] === p.id) settings.presetOn = { ...settings.presetOn, [p.kind]: '' }
}

// Miniatura presetu (kafelek w Studio), 480×270.
export function presetThumb(p: Preset) {
  const c = document.createElement('canvas'); c.width = 480; c.height = 270
  const ctx = c.getContext('2d'); ctx.scale(480 / W, 270 / H)
  try { drawPreset(ctx, p.kind, p.data, 4000) } catch (e) { console.error('Miniatura presetu:', e) } // kafelek bez obrazka, ale reszta działa
  return c.toDataURL('image/jpeg', 0.85)
}
// własna scena z planszą (Odliczanie, Koniec, Życie kościoła) wraca razem ze swoim presetem
setPresetHook(m => { const p = (settings.studioPresets || []).find(x => x.id === m.preset); if (p) { writeLook(p.kind, p.data); settings.presetOn = { ...settings.presetOn, [p.kind]: p.id } } })
