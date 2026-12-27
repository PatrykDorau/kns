// Pulpit streamu: stan nadawania (electron/streamer.cjs), YouTube (electron/youtube.cjs) i ATEM (electron/atem.cjs).

// Nadawanie (FFmpeg) — wysyłane przez proces główny przy każdej zmianie.
export interface StreamState {
  running: boolean
  starting: boolean
  encoder?: string
  fps?: number
  bitrate?: string
  time?: string
  drop?: number
  speed?: string
  error?: string
  restarts?: number
  previewUrl?: string
  backlog?: number // ile sekund obrazu czeka na wysłanie
  stalled?: boolean
  skipped?: number
  target?: number // docelowa przepływność (kb/s)
}

export interface YtIssue {
  severity: string
  reason: string
  text: string
}

// Stały klucz transmisji aplikacji.
export interface YtStream {
  id: string
  url: string
  key: string
  backupUrl: string
  status: string // np. active, inactive
  health: string
  issues: YtIssue[]
}

export interface YtBroadcast {
  id: string
  title: string
  description: string
  start: string
  status: string // created, ready, testing, live…
  privacy: string
  streamId: string
  chatId?: string // czat na żywo tej transmisji
  url: string
  autoStart: boolean
  autoStop: boolean
  monitor: boolean
  viewers?: number
}

// Miniatura transmisji: układ, kolor i co na niej pokazać
export interface ThumbLook { layout: 'fragment' | 'srodek', color: string, passage: boolean, speaker: boolean, date: boolean, brand: boolean }
// Ustawienia nowej transmisji: z czego składa się tytuł i opis, reszta jak w YouTube Studio
export interface YtForm {
  parts: { title: boolean, passage: boolean, speaker: boolean, date: boolean }
  desc: string // stały opis
  info: boolean // w opisie dane nabożeństwa (data, kazanie, zespół)
  songs: boolean // w opisie lista pieśni
  kids: boolean; dvr: boolean; embed: boolean
  latency: string; category: string; tags: string; playlist: string
}
export interface YtOverview {
  loggedIn: boolean
  channel?: string
  channelId?: string
  stream?: YtStream
  broadcasts?: YtBroadcast[]
  error?: string
}

export interface AtemInput {
  id: number
  name: string
  short?: string
  [field: string]: unknown
}

export interface AtemState {
  connected: boolean
  address: string
  model?: string
  inputs: AtemInput[]
  program: number | null
  preview: number | null
  streaming: string
  recording: string
  service?: { name: string; url: string; hasKey: boolean } | null
  error?: string
  via?: 'usb' // ATEM po USB (pomocnik z SDK Blackmagic) zamiast sieci
  usb?: { connected: boolean; error: string }
}
