// Most do procesu głównego Electrona (electron/preload.cjs → window.api).
// Wywołania „invoke” zwracają obietnicę; „on…” rejestrują słuchacza i zwracają funkcję, która go odpina.

type Invoke = (...args: any[]) => Promise<any>
type Listen<T = any> = (handler: (data: T) => void) => () => void

export interface DisplayInfo {
  id: number
  label?: string
  primary?: boolean
  bounds?: { x: number; y: number; width: number; height: number }
  [field: string]: unknown
}

export interface OutputState {
  open: boolean
  fullscreen: boolean
  waiting: boolean
}

export interface KnsApi {
  webUrl: Invoke
  webClear?: Invoke
  // rzutnik
  getDisplays: () => Promise<DisplayInfo[]>
  onDisplays: Listen<DisplayInfo[]>
  openOutput: Invoke
  closeOutput: Invoke
  outputSource?: () => Promise<{ id: string, width: number, height: number } | null>
  outputFrame?: (width?: number) => Promise<Uint8Array | null>
  onOutputState: Listen<OutputState>
  stageOpen: Invoke
  stageClose: Invoke
  onStageState: Listen<{ open: boolean, full?: boolean }>
  show: (payload: unknown) => void
  videoCmd: (cmd: unknown) => void
  onVideoState: Listen
  kidsOverlay: (state: { calls: { id: number, num: string, room?: string }[], pos: string, inPage?: boolean }) => void // wezwania z Kids Club nad rzutnikiem
  // pliki i dane
  pickFiles: Invoke
  importFiles: Invoke
  readPdf: Invoke
  fetchFile: Invoke
  saveImage: Invoke
  pptxToSlides: Invoke
  onPptxProgress: Listen
  pptxData: Invoke
  pptxSlide: Invoke
  pptxDone: (error?: string) => void
  removeFile: Invoke
  pickMusic: Invoke
  pathForFile: (file: File) => string
  loadStore: Invoke
  saveStore: Invoke
  pickSongFiles: Invoke
  songsFromDrive: Invoke
  onSongsDriveProgress: Listen
  exportSongs: Invoke
  exportService: Invoke
  importService: Invoke
  sharedPick: Invoke
  sharedSuggest: Invoke
  sharedEnsure: Invoke
  mirrorNames: Invoke
  mirrorUpload: Invoke
  mirrorFetch: Invoke
  mirrorClean: Invoke
  mirrorHave: Invoke
  mirrorWipe: Invoke
  mirrorRead?: (file: string, offset: number, len: number) => Promise<{ data?: Uint8Array, size?: number, error?: string }>
  mirrorWrite?: (name: string, offset: number, data: Uint8Array) => Promise<{ ok?: boolean, error?: string }>
  mirrorCommit?: (name: string, size: number) => Promise<{ path?: string, error?: string }>
  onMirrorProgress: (cb: (p: { name: string, got: number, total: number }) => void) => () => void
  onMirrorUpProgress?: (cb: (p: { name: string, sent: number, size: number }) => void) => () => void
  googleLogin: Invoke
  onGoogleExpired?: (cb: () => void) => () => void
  loginAgain: Invoke
  loginCancel: Invoke
  loginCopy: Invoke
  onLoginState?: (cb: (s: { on: boolean, kind?: string, denied?: boolean }) => void) => () => void
  googleLogout: Invoke
  googleStatus: Invoke
  cloudIdToken: Invoke
  cloudMapFiles: Invoke
  cloudStoreFiles: Invoke
  sharedCheck: Invoke
  sharedAccount: Invoke
  sharedRead: Invoke
  sharedWrite: Invoke
  sharedRemove: Invoke
  sharedSongsRead: Invoke
  sharedSongsWrite: Invoke
  exportBackup: Invoke
  importBackup: Invoke
  // sygnały dla kamerzysty
  setCue: Invoke
  sendCue: Invoke
  onCueClients: Listen
  onCueRemote: Listen
  onCueQuota: Listen
  userName: Invoke
  biblePick: Invoke
  updateState: Invoke
  installUpdate: Invoke
  onUpdate: Listen
  // pilot w telefonie, napisy
  setRemote: Invoke
  setLyrics: Invoke
  // pulpit streamu: ATEM i YouTube
  atemConnect: Invoke
  atemDisconnect: Invoke
  atemState: Invoke
  atemRun: Invoke
  atemUsb: Invoke
  onAtemState: Listen
  ytStatus: Invoke
  ytLogin: Invoke
  ytLogout: Invoke
  ytOverview: Invoke
  ytCreate: Invoke
  ytUpdate: Invoke
  ytDetails: Invoke
  ytLast: Invoke
  ytDelete: Invoke
  ytEnd: Invoke
  ytDescribe?: Invoke
  ytThumb: Invoke
  ytBind: Invoke
  ytKeep: Invoke
  ytGoLive: Invoke
  ytChat: Invoke
  ytChatSend?: Invoke
  ytVideos: Invoke
  ytPlaylists: Invoke
  ytPlaylist: Invoke
  ytpArm: Invoke
  btSkip: Invoke
  ytpPlay: Invoke
  ytpPause: Invoke
  ytpResume: Invoke
  ytpSeek: Invoke
  ytpState: Invoke
  streamDevices: Invoke
  streamState: Invoke
  streamStart: Invoke
  streamStop: Invoke
  streamSession?: Invoke
  streamForget?: Invoke
  streamKbps?: (kbps: number) => void
  streamAhead?: (ms: number) => void
  netUpload?: Invoke
  alarmSend?: Invoke
  streamAudio: Invoke
  captureTarget: Invoke
  hostname: () => Promise<string>
  projCheck?: Invoke
  projIProjection?: Invoke
  looksWrite?: Invoke
  looksRead?: Invoke
  gpuInfo?: () => Promise<{ gpus: { vendor: string }[], high: boolean }>
  gpuHigh?: () => Promise<{ ok?: boolean, error?: string }>
  restartApp?: () => Promise<void>
  streamLyrics: (text: string) => void
  onStreamState: Listen
  streamStartStudio: Invoke
  streamBenchStudio?: Invoke
  studioVideo: (buf: ArrayBuffer | Uint8Array) => void
  studioVideoPort?: () => void
  studioGap?(): void
  studioAudio: (buf: ArrayBuffer | Uint8Array) => void
  onStudioNeedKey: Listen
  onStudioOwe?: Listen<number>
  telemetry?: (line: string) => void
  debugExport?: (snapshot: unknown) => Promise<{ file?: string, size?: number, error?: string }> // „Eksport debug” (src/main/debug.ts)
  // zużycie komputera (Stream): % procesora (całość i ta aplikacja), RAM (%, MB), karta: 3D i koder wideo (%), pamięć karty (MB); null — brak liczników
  sysUsage?: () => Promise<{ cpu: number, appCpu: number, ram: number, ramUsed: number, ramTotal: number, appMem: number, gpu: number | null, gpuEnc: number | null, gpuMem: number | null, top?: { n: string, v: number }[] }>
  // nagrywanie samej kamery: pendrive'y (dyski wymienne), pliki nagrania, kawałki
  recDrives?: () => Promise<{ drives: { root: string, label: string, free: number, size: number, fs: string }[], local: string }>
  recOpen?: (dir: string, name: string, ext: string) => Promise<{ id?: number, file?: string, error?: string }>
  recWrite?: (id: number, chunk: Uint8Array) => Promise<string>
  recClose?: (id: number) => Promise<void>
  recShow?: (file: string) => Promise<void>
  webInput?: (webContentsId: number, ev: any) => void // strona na rzutniku: zdarzenie myszy/klawiatury do podglądu i rzutnika
  wizjaAvailable?: () => Promise<boolean>
  wizjaStart?: (o: { fps: number, kbps: number, quality: string, dry?: boolean }) => Promise<string>
  wizjaStop?: () => void
  wizjaState?: (patch: any) => void
  wizjaReady?: () => void
  onWizjaState?: (h: (patch: any) => void) => () => void
  onWizjaStats?: (h: (s: any) => void) => () => void
  onWizjaNeedFull?: (h: () => void) => () => void
  onWizjaError?: (h: (msg: string) => void) => () => void
  onBattery?: Listen<boolean>
  battery?: () => Promise<boolean>
  // wykrywanie pieśni po śpiewie (whisper.cpp na tym komputerze)
  whisperInfo?: () => Promise<{ program: boolean, models: Record<string, boolean>, running: boolean }>
  whisperDownload?: (model: string) => Promise<{ ok?: boolean, error?: string }>
  whisperCancel?: () => Promise<void>
  onWhisperProgress?: Listen<number>
  whisperStart?: (model: string) => Promise<string>
  whisperStop?: () => Promise<void>
  whisperHear?: (pcm: Uint8Array) => Promise<{ text?: string, cut?: boolean, ms?: number, error?: string }>
  remoteState: (state: unknown) => void
  onRemoteCmd: Listen
  // okno rzutnika
  outputReady: () => void
  outputPainted?: () => void
  onShow: Listen
  onVideoCmd: Listen
  onKids: Listen
  videoState: (state: unknown) => void
}

declare global {
  interface Window {
    api: KnsApi
    rzutnik?: unknown // uchwyt do stanu z konsoli i w testach
    rzutnikStream?: unknown
  }
}
