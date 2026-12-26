// Studio streamu: wygląd obrazu (podgląd i wizja) i odtwarzanie materiałów.
import type { TextStyle } from './library'

export type SceneId = 'camera' | 'projector' | 'countdown' | 'media' | 'life' | 'end' | 'split' | TextScene
// Sceny z własną treścią (services/studio/sceneText.ts)
export type TextScene = 'points' | 'duo' | 'reply' | 'supper' | 'title' | 'break'
export interface SceneText {
  points?: { title: string, list: string[], n: number, shift: number } // n — ile punktów już widać; shift — przesunięcie wycinka kamery
  duo?: { src: string, side: 'left' | 'right' | string, shift: number }
  reply?: { head: string, text: string, link: string, label: string, shift: number }
  supper?: { title: string, text: string, ref: string }
  title?: { head: string, title: string, sub: string }
  break?: { title: string, sub: string }
}
// Własna scena: rodzaj (scene) i zapisany wygląd z podglądu
export interface MyScene { id: string, name: string, scene: string, data: Record<string, any>, shot?: string, preset?: string }
// Okienko PIP: źródło (CAM_SRC — kamera, PROJ_MEDIA — rzutnik, ANN_MEDIA — ogłoszenia, id materiału z Biblioteki), róg, wielkość
export interface PipBox { id: string, src: string, corner: Corner | string, size: BoxSize }
export type Corner = 'tl' | 'tr' | 'bl' | 'br'
export type BoxSize = 'small' | 'medium' | 'large' | string

export interface Pip {
  corner: Corner | string
  size: BoxSize
  on: boolean // kamera w okienku (na każdej scenie poza Kamerą)
}

// Wygląd plansz (kopia ustawień): odliczanie, koniec.
export interface LookStyles { cd: any, end: any, life?: any }
export type PresetKind = 'cd' | 'end' | 'life' | 'banner' | 'prayer' | 'lower' | 'verse' | 'qr'
export interface Preset { id: string, kind: PresetKind, name: string, desc: string, data: any }

// Wygląd jednej strony (podgląd albo wizja).
export interface Look {
  scene: SceneId | string
  my?: string // id własnej sceny, z której wziął się ten wygląd
  sc?: SceneText | null // treść sceny (podgląd bez tego — z ustawień)
  lyricsOn: boolean
  musicTag?: boolean // „Teraz gra” na obrazie
  verse?: { text: string, ref: string, tr: string, look?: any, sample?: boolean } | null // werset na obrazie
  lowerThird: boolean
  loop?: boolean // tylko podgląd w Przygotowaniu: rysowanie gór w kółko
  lowerLook?: { textSize?: number, tx?: Record<string, { dx?: number, dy?: number, s?: number, c?: string, ls?: number, f?: string, b?: boolean, i?: boolean, u?: boolean, o?: number, sh?: boolean }>, texts?: { id: string, str: string, x: number, y: number }[], ink?: string, outline?: string, photo?: string, photoSize?: string, pic?: string, style?: string, name?: string, sub?: string, color?: string, logo?: boolean } | null // wizja: pasek mówcy z chwili wysłania
  pip: Pip
  lowerAt: number
  lowerOff: number
  media: string // materiał na cały ekran (scena „Media”)
  omedia: string // materiał jako nakładka
  ovl: 'off' | 'full' | 'corner'
  endOvl: boolean // baner (nakładka u dołu)
  banner?: { list: any[], sec: number, at?: number } | null // wizja: banery z chwili wysłania i kiedy ruszyły (podgląd — bieżące ustawienia)
  prayer: boolean // czas modlitwy (napis u dołu)
  prayerLook?: { textSize?: number, tx?: Record<string, { dx?: number, dy?: number, s?: number, c?: string, ls?: number, f?: string, b?: boolean, i?: boolean, u?: boolean, o?: number, sh?: boolean }>, texts?: { id: string, str: string, x: number, y: number }[], ink?: string, outline?: string, style?: string, head?: string, text?: string, sub?: string, link?: string, label?: string } | null // wizja: napisy z chwili wysłania
  qr?: boolean // nakładka „Kod QR” (własny link)
  qrLook?: any // wizja: kopia z chwili wysłania (podgląd — bieżące ustawienia)
  styles?: LookStyles | null // wizja: wygląd plansz z chwili „Na wizję” (null — bieżące ustawienia)
  mpos: { corner: Corner | string; size: BoxSize }
  pips?: PipBox[] // okienka PIP (kilka naraz, na każdej scenie)
  split?: { a: string, b: string } // scena „Dwa okna”: lewe i prawe źródło (jak w PIP)
}

// Odtwarzanie materiałów (wspólne dla podglądu i wizji).
export interface MediaPlay {
  playing: boolean
  loop: boolean
  volume: number
  slides: Record<string, number> // id prezentacji → numer slajdu
  time: number
  duration: number
}

// Slajd pętli ogłoszeń w Stream: grafika, karta z tekstem albo karta najbliższego nabożeństwa.
export interface StudioSlide {
  id: string
  title: string
  sermon?: boolean // karta kazania (w pętli odliczania)
  image?: string
  text?: string
  service?: boolean
  own?: boolean // dodane na pulpicie (settings.studioExtra)
}

// To, co pokazuje rzutnik na tym komputerze.
export interface ProjectorShown {
  kind: 'image' | 'video' | 'text' | 'none' | string
  url?: string
  token?: string // ekran pytań (Q&A)
  text?: string
  style?: Partial<TextStyle>
  playing?: boolean
  time?: number
  at?: number
  ask?: boolean // materiału nie ma na tym komputerze, a pobranie czeka na decyzję (w trakcie transmisji)
  fit?: string
  remote?: boolean // materiał z rzutnika na innym komputerze (własna kopia Streamu)
  rejected?: boolean // ten materiał odrzucono na Streamie — nie pobiera się (na rzutniku „Do Streamu” wysyła go jednak)
  missing?: boolean // pliku nie ma jeszcze na Dysku
}

export interface EndCard {
  account: string
  phone: string
  name: string
  title: string
  youtube: string
  spotify: string
}

export interface StudioState {
  airPreset: Partial<Record<PresetKind, string>> // który preset jest na wizji
  bannerPv: number // który baner z kolejki widać na podglądzie
  program: Look
  preview: Look
  prepOpen: boolean
  direct: boolean
  lyrics: string
  slideEvery: number
  hidden: string[]
  slideId: string
  skipped: number
  paintMs: number
  outFps?: number // klatki na sekundę, które naprawdę wyszły z kodera (telemetria)
  encLat?: number // ile ms koder karty trzyma klatkę (od oddania do gotowego kawałka)
  late: number
  audioDb: number
  audioPeak: number
  audioCh: number[]
  monitor: boolean
  clipAt: number
  silentFor: number
  camera: string
  cameraLabel: string
  audio: string
  fps: number
  bitrate: number
  live: boolean
  error: string
  encoder: string
  hardware: boolean | null
  remoteScreen: boolean
  projector: ProjectorShown
  countdownTo: number
  left: number
  autoCamera: boolean
  end: EndCard
  mplay: MediaPlay
}

// Stan odbioru obrazu rzutnika przez sieć.
export type ScreenState = 'off' | 'connecting' | 'on'
