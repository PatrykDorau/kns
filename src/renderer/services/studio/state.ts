// Stan studia streamu: wygląd podglądu i wizji, sceny, nakładki, odtwarzanie materiałów, stan nadawania.
// Studio streamu: cały obraz transmisji składa aplikacja (płótno 1920×1080) — kamera z ATEM (USB), napisy pieśni
// z prawdziwym cieniem, sceny (odliczanie z ogłoszeniami, pętla ogłoszeń, rzutnik, rzutnik + kamera w okienku,
// plansza końcowa) i pasek z mówcą. Kodowanie: WebCodecs, sprzętowo na karcie graficznej (H.264 High, stała
// przepływność, klatka kluczowa co 2 s) → FFmpeg w procesie głównym tylko wysyła na YouTube. Dźwięk: ATEM (USB)
// + dźwięk filmów ze scen, zmiksowany tutaj (PCM 48 kHz) → FFmpeg koduje AAC.
// Jak w ATEM i na rzutniku: zmiany (scena, pasek mówcy, napisy, okienko) najpierw idą na Podgląd, a na wizję
// dopiero po „Na wizję” — chyba że włączone „Od razu na wizję”. Podgląd rysowany w połowie rozdzielczości.
// Działa niezależnie od otwartego widoku (moduł), żeby wyjście z ekranu Stream nie przerwało transmisji.
import { reactive } from 'vue'
import type { Look, StudioState } from '@/types'

export const W = 1920, H = 1080
// „Materiał” specjalny: ogłoszenia w pętli (zakładka „Ogłoszenia” — które i co ile sekund)
export const ANN_MEDIA = '@ann'
// „Materiał” specjalny: to, co pokazuje rzutnik (scena Rzutnik) — w okienku na innej scenie albo na cały kadr
export const PROJ_MEDIA = '@rzutnik'
// źródło okienka: kamera (ATEM)
export const CAM_SRC = '@kamera'

export const SCENES = [
  ['camera', 'Kamera'],
  ['projector', 'Rzutnik'],
  ['countdown', 'Odliczanie'],
  ['media', 'Materiał'],
  ['life', 'Życie kościoła'],
  ['end', 'Koniec'],
  ['split', 'Dwa okna'],
  ['duo', 'Slajd i kaznodzieja'],
  ['reply', 'Odpowiedź'],
  ['supper', 'Wieczerza'],
  ['title', 'Tytuł części'],
  ['break', 'Przerwa'],
]
// Na których scenach są nakładki (napisów i paska mówcy na planszach — odliczanie, koniec — nie ma celowo);
// kamera w okienku — na każdej scenie poza Kamerą.
// Nakładki działają na każdej scenie (zawsze nad sceną) — bez ograniczeń; pip (stara kamera w rogu) — tam, gdzie scena ma własną kamerę w rogu
const ALL_SCENES = SCENES.map(s => s[0])
export const OVERLAYS = { verse: ALL_SCENES, qr: ALL_SCENES, musicTag: ALL_SCENES, lyrics: ALL_SCENES, lowerThird: ALL_SCENES, media: ALL_SCENES, end: ALL_SCENES, prayer: ALL_SCENES, pip: ['projector', 'countdown', 'media', 'end'], pips: ALL_SCENES }
// media — materiał na cały ekran (scena „Media”); omedia — materiał jako nakładka na kamerze/rzutniku,
// ovl: 'off', 'full' (cały kadr — PNG z przezroczystym tłem, napis bez tła), 'corner' (okienko w rogu, mpos)
const look = (): Look => ({ scene: 'camera', my: '', sc: null, lyricsOn: true, musicTag: false, verse: null, lowerThird: false, pip: { corner: 'br', size: 'small', on: false }, lowerAt: 0, lowerOff: 0, media: '', omedia: '', ovl: 'off', endOvl: false, prayer: false, qr: false, mpos: { corner: 'tr', size: 'small' }, pips: [], split: { a: CAM_SRC, b: PROJ_MEDIA } })
// Klatki, które naprawdę wyszły z kodera (WebCodecs) albo poszły do FFmpeg, i chwila startu kodowania —
// niezależna miara strat (oczekiwane = czas × kl./s). Zwykły obiekt: zmienia się co klatkę, nie ma budzić widoku.
// dup — powtórzone, bo takt rysowania się spóźnił; owed — do nadrobienia po pominięciu (koder/FFmpeg zajęty);
// gap — terminy porzucone po bardzo długiej przerwie (> 10 s).
// due — koder natywny: ile klatek powinno już wyjść (liczy proces główny, razem z sent — co sekundę); -1 — z czasu
export const frames = { sent: 0, liveAt: 0, dup: 0, owed: 0, gap: 0, due: -1 }
export const studio = reactive<StudioState>({
  program: look(), // to, co idzie na YouTube
  preview: look(), // to, co przygotowujemy
  prepOpen: false, // otwarte „Przygotowanie” — podgląd pulpitu rysuje się rzadziej (oszczędność dla laptopa)
  direct: false, // „Od razu na wizję” — zmiany od razu na wizji (bez podglądu)
  lyrics: '',
  slideEvery: 8, // co ile sekund następne ogłoszenie
  hidden: ['svc'], // wyłączone slajdy (id); „svc” — karta najbliższego nabożeństwa
  slideId: '', // slajd na wizji teraz
  skipped: 0, // klatki pominięte, bo karta graficzna nie nadążała
  paintMs: 0, // średni czas rysowania jednej klatki (ms)
  outFps: 0, // klatki/s, które naprawdę wyszły z kodera (z telemetrii, co sekundę)
  encLat: 0, // ile ms koder karty trzyma klatkę (od oddania do gotowego kawałka) — ostatnia sekunda
  late: 0, // klatki, które nie powstały — pętla rysowania spóźniona (komputer zajęty)
  audioDb: -100, // szczyt dźwięku w ostatniej chwili (dBFS)
  audioPeak: -100, // najwyższy szczyt z ostatnich 1,5 s (kreska na mierniku)
  monitor: false, // odsłuch transmisji w słuchawkach (audio.ts setMonitor) — po uruchomieniu zawsze wyłączony
  audioCh: [-100, -100, -100, -100], // miernik stereo: szczyt L, szczyt P, zapamiętany szczyt L, P (dBFS)
  clipAt: 0, // kiedy ostatnio był przester (ms)
  micLost: false, // wybrany mikrofon zniknął (kabel USB, reset ATEM) — audio.ts szuka go dalej
  silentFor: 0, // ile sekund cisza (np. odpięty kabel z miksera)
  cameraLabel: '', // nazwa urządzenia, które naprawdę gra (pusta — kamera nie gra)
  camera: '', audio: '', fps: 30, bitrate: 6800000, live: false, error: '', encoder: '',
  hardware: null, // null — nie sprawdzono; true/false — czy karta koduje H.264
  remoteScreen: false, // obraz rzutnika przez sieć dociera
  projector: { kind: 'none' }, // to, co pokazuje rzutnik (etap 2): { kind: 'image'|'video'|'text'|'none', url, text, style, playing, time, at }
  bannerPv: 0, // który baner z kolejki widać na podglądzie
  airPreset: {}, // który preset jest na wizji: { cd, end, banner, prayer }
  countdownTo: 0, // odliczanie do tej chwili (ms); 0 — do godziny najbliższego nabożeństwa
  left: 0, // ile sekund zostało (do pulpitu)
  autoCamera: false, // po zerze (i 3 s „Zaczynamy”) samo przełącza na Kamerę
  end: { account: '', phone: '', name: 'Kościół Na Skale', title: 'Darowizna', youtube: '', spotify: '' }, // plansza końcowa
  // odtwarzanie materiałów (wspólne dla podglądu i wizji — jak napisy, działa od razu): film gra, pętla, głośność,
  // slajd prezentacji (dla każdej osobno)
  mplay: { playing: true, loop: false, volume: 1, slides: {}, time: 0, duration: 0 },
})
