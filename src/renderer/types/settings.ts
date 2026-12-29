// Ustawienia aplikacji na komputer (zapisywane na dysku razem z biblioteką).
import type { ServiceSongRef, TextStyle } from './library'
import type { ThumbLook, YtForm } from './stream'
import type { MyScene, Preset, PresetKind, SceneText } from './studio'

// Widok aplikacji: służba albo ekran organizacji (kalendarz, osoby).
export type Role = 'display' | 'stream' | 'planner' | 'calendar' | 'people'

// Przebieg nabożeństwa: co ma się ustawić przy punkcie programu
export interface RunLook {
  scene: string, shot?: string, lower?: boolean, prayer?: boolean, lyrics?: boolean
  preset?: string // plansza (Odliczanie, Życie kościoła, Koniec): który preset; puste — ten, który jest wybrany
  ann?: string // co zamiast ogłoszeń na tej planszy: '' — jak w presecie, 'app' — ogłoszenia, 'pick' — tylko wybrane (annOnly), inaczej id materiału
  annOnly?: string[]
  media?: string // scena „Materiał”: co pokazać
}
// Własny przebieg: zmiany nałożone na program z planu. Klucz punktu to rodzaj i kolejny numer („ogloszenia#2”), więc
// ustawienie „drugich ogłoszeń” działa także na następnym nabożeństwie.
export interface RunOwn { key: string, name: string, detail?: string, time?: string }
export interface RunPlan { order?: string[], hide?: string[], own?: RunOwn[], patch?: Record<string, { name?: string, detail?: string, time?: string, look?: Partial<RunLook> }> }

export interface Settings {
  fadeMs: number // 0 = bez przejścia
  copyFiles: boolean
  remote: boolean
  // napisy pieśni dla OBS
  lyrics: boolean
  lyricsPos: string
  lyricsSize: number
  lyricsBar: boolean
  lyricsOnline: boolean
  kidsCalls?: boolean // wezwania z Kids Club (moduł Kids Club) na rzutniku — domyślnie tak
  kidsPos?: string // miejsce nakładki: top | bottom | top-left | top-right | bottom-left | bottom-right
  mirrorStream?: boolean
  mirrorDirect?: boolean // pliki rzutnika do Streamu bezpośrednio między komputerami (pierwszeństwo przed Dyskiem)
  mirrorDrive?: boolean // pliki rzutnika do Streamu przez Dysk Google
  mirrorBlock?: string[] // komputery ze Streamem (id), którym rzutnik nie wysyła bezpośrednio
  mirrorLive?: boolean
  mirrorAsk?: boolean // Stream: nowe pliki z rzutnika czekają na „Przyjmij” (domyślnie tak); false — przyjmowane same
  streamAutoFiles?: boolean // Stream: po wejściu załączniki najbliższego nabożeństwa same do Biblioteki Streamu (domyślnie tak)
  mirrorAutoWipe?: boolean // Stream: lista „Z rzutnika” i pliki czyszczone same 15 min po końcu transmisji (domyślnie tak)
  mirrorLiveOn?: boolean // jednorazowe włączenie mirrorLive po zmianie domyślnej
  smoothPreview?: boolean // płynny podgląd filmu z rzutnika (domyślnie tak; sam się wyłącza, gdy rzutnik gubi klatki)
  guide?: Record<string, { day: string, step: string, done: string[] }> // „Krok po kroku”: postęp z danego dnia (Rzutnik, Stream)
  checkItems?: { id: string, text: string }[] // własne punkty listy przed transmisją
  checkDone?: { day: string, ids: string[] } // co odhaczono tego dnia
  cardPhotos?: { name: string, pic: string }[] // zdjęcia na karty ogłoszeń, osobno od galerii paska mówcy
  speakerPhotos?: { id: string, name: string, pic: string, on?: boolean }[] // galeria mówców: imię, grafika z Biblioteki, wybrane zdjęcie
  studioPresets?: Preset[] // przygotowane plansze i nakładki (Przygotowanie)
  presetsV?: number // wersja presetów (uzupełnienie starych, nowe gotowe)
  lifeLook?: any // scena „Życie kościoła”: ramka
  splitLook?: { bg: string, c1: string, c2: string, image: string, dim: number, ink?: string, draw?: boolean, accent?: string } // scena „Dwa okna”: tło (dark — ciemne, ruchome; reszta jak w Odliczaniu)
  presetOn?: Partial<Record<PresetKind, string>> // wybrany preset (na podglądzie)
  lowerLook?: { ink?: string, outline?: string, photo?: string, photoSize?: string, style?: string, name: string, sub: string, color: string, logo: boolean } // pasek mówcy: napisy (puste — z nabożeństwa), kolor, logo
  lyricsKey: string
  stageOn?: boolean // ekran sceny (kaznodzieja, zespół) — kanał na żywo do strony /scena
  stageKey?: string // klucz adresu ekranu sceny (stały; „Nowy adres” go zmienia)
  stageMsgs?: string[] // własne szybkie wiadomości na ekran sceny
  stageDisplay?: number | null // monitor, na którym ostatnio otwarto ekran sceny
  remoteToken: string
  songSort: 'number' | 'title'
  // wykrywanie pieśni po śpiewie (stores/songListen.ts)
  listenInput?: string // wejście dźwięku (nazwa); puste — to samo co w Streamie
  listenModel?: string // 'small' (domyślny, szybki) | 'turbo' (dokładniejszy, na mocny procesor)
  listenAuto?: boolean // pieśni z listy wchodzą na rzutnik same (domyślnie nie)
  rehearsalPos?: { x: number, y: number } // gdzie stoi małe okienko próby (ułamek wolnego miejsca w oknie, 0–1)
  rehearsal?: { at: number, songs: { id: string, order: number[], times: number, fixed?: boolean }[] } // zapis próby: pieśni po kolei i kolejność zwrotek (services/songDetect/rehearsal.ts)
  service: ServiceSongRef[] // pieśni na najbliższe nabożeństwo
  serviceTrash?: (ServiceSongRef & { at: number })[] // zdjęte z listy (do przywrócenia na to samo miejsce)
  activeService: string | null
  sharedDir: string
  cue: boolean
  cueToken: string
  // pulpit streamu
  atemAddress: string
  atemDirect: boolean
  atemFolded?: boolean // ATEM w prawej kolumnie zwinięty
  ytPrivacy: string
  ytThumbs?: Record<string, string> // transmisja → plan, z którego ustawiono miniaturę
  ytForm?: Partial<YtForm> // tytuł, opis i ustawienia nowych transmisji — zostają na następny raz
  ytOwnTitle?: string[] // transmisje z własnym tytułem (nie przypominamy, że różni się od planu)
  ytPlan?: { id: string, at: number } | null // samoczynny start zaplanowanej transmisji
  ytThumbLook?: Partial<ThumbLook> // miniatura transmisji: układ, kolor, co na niej jest — zostaje na następny raz
  ytThumbOwn?: { svc: string, text?: string, pic?: string, on?: boolean } // własny napis i własny obraz — tylko dla jednego nabożeństwa
  ytAutoThumb?: boolean // miniatura z planu sama przy tworzeniu/starcie transmisji (domyślnie tak)
  streamVideo: string
  streamAudio: string
  streamQuality: string
  streamFps: number
  streamEngine: 'studio' | 'simple' | string
  studioCamera: string
  studioAudio: string
  monitorOut?: string // odsłuch: wyjście dźwięku (nazwa urządzenia; puste — domyślne)
  monitorVol?: number // odsłuch: głośność 0…1
  studioGain?: number // wzmocnienie dźwięku z miksera w dB (suwak przy mierniku)
  bibleName?: string // ostatnio używany przekład
  biblePer?: number // wersetów na slajd
  audioLimit?: boolean // ogranicznik: szczyty nie przesterowują transmisji (domyślnie włączony)
  audioDelay?: number // dźwięk z miksera względem obrazu w ms: plus — później, minus — wcześniej
  eco?: boolean // oszczędzanie laptopa zawsze (puste — samo, gdy procesor jest zajęty)
  adaptKbps?: boolean // słaby internet: przepływność sama spada i wraca w trakcie
  alarm?: boolean; alarmTopic?: string // alarm na telefon, gdy transmisja ma problem
  runLog?: { broadcast: string, marks: { t: number, name: string }[] } // kiedy zaczął się który punkt — rozdziały na YouTube
  recAuto?: boolean // nagrywanie samej kamery (pendrive) rusza i kończy się razem z transmisją
  recDrive?: string // wybrany pendrive do nagrań („E:\”); brak/niepodłączony — pierwszy podłączony
  recFolded?: boolean // sekcja „Nagrywanie” zwinięta
  streamKbps: number
  pipCorner: string
  pipSize: string
  studioAutoCamera: boolean
  studioDirect: boolean
  foldsInit?: boolean // sekcje prawej kolumny zwinięte na start (raz, potem zostaje jak ustawione)
  ytFolded: boolean
  gimbalFolded?: boolean // sekcja „Gimbale DJI (Bluetooth)” zwinięta
  gimbalNames?: Record<string, string> // własne nazwy gimbali („Kamera 1”) według nazwy Bluetooth
  gimbalShots?: Record<string, { name: string, yaw: number, pitch: number, zoom: number | null, zoom2?: number | null, time?: number | null, thumb?: string, focusMode?: 'go' | 'af' | 'keep', zoomMode?: 'go' | 'keep', fu?: number | null, lens?: number | null }[]> // zapisane ujęcia (kąt + zoom) według nazwy Bluetooth gimbala
  gimbalRemote?: boolean // pilot kamer na telefonie włączony (kanał „kamery-<klucz>”)
  gimbalSpeed?: number // dawna wspólna szybkość joysticka, % — domyślna dla gimbalTune
  gimbalAfMethod?: Record<string, 'motor' | 'atem'> // autofocus: silnikiem F (obraz z ATEM po USB) albo kamerą przez ATEM
  gimbalFocusCal?: Record<string, { rate: number, L: number, o: number, at: number }> // kalibracja silnika F na obiektywie bez ograniczników (okno ostrości)
  gimbalLens?: Record<string, number> // ostatnio wysłana ostrość przez ATEM (0–1)
  gimbalArrows?: boolean // strzałki na klawiaturze sterują gimbalem w całym Studiu
  gimbalArrowsFor?: string // którym (nazwa), gdy jest kilka
  gimbalFov?: Record<string, number> // podążanie za osobą: kąt widzenia kadru w poziomie (°), według nazwy gimbala
  gimbalMore?: boolean // Lock i roll przy joysticku rozwinięte
  gimbalMapFull?: boolean // mapa ujęć: cały zakres zamiast dopasowania do ujęć
  gimbalTune?: Record<string, { speed?: number, speedX?: number, speedY?: number, smooth: number, axis?: boolean, time?: number, rate?: number, stepF?: number, stepZ?: number, hold?: number, afMin?: number, afMax?: number }> // szybkość, płynność, jedna oś joysticka, czas przejścia do ujęć, osobno dla każdego gimbala
  gimbalAtem?: Record<string, number> // wejście ATEM z kamerą na tym gimbalu (do autofocusa i podglądu ujęcia)
  camCtl?: Record<number, { iris?: number, iso?: number, kelvin?: number, tint?: number, shutter?: number, gain?: number }> // ostatnio wysłane ustawienia kamery Blackmagic (według wejścia ATEM)
  gimbalAutoFocus?: Record<string, boolean> // autofocus przez ATEM po dojechaniu do ujęcia
  camsFolded?: boolean // pasek „Kamery” zwinięty do samych ujęć
  gimbalRemoteKey?: string // klucz pilota kamer — stały, „Nowy kod” zmienia
  multiviewDevice?: string // przejściówka HDMI–USB z multiview ATEM (nazwa urządzenia); pusta — nie używam
  multiviewTiles?: Record<string, { x: number, y: number, s: number }> // okienko kamery na multiview (0–1), według nazwy Bluetooth gimbala
  cfgFolded: boolean
  monSize?: string // rozmiar podglądu i wizji w lewej kolumnie: s | m | l
  audioFolded?: boolean // panel dźwięku pod wizją zwinięty do jednego wiersza
  sceneDefaults?: Record<string, Record<string, any>> // domyślny wygląd sceny (dwuklik — na podgląd)
  runLooks?: Record<string, RunLook> // przebieg nabożeństwa: co ustawić przy rodzaju punktu programu
  runCustom?: Record<string, RunPlan> // własny przebieg: '*' — każde nabożeństwo, id — tylko to jedno, '_quick' — szybkie akcje
  quickBar?: boolean // pasek szybkich akcji nad scenami (domyślnie widoczny)
  runBar?: boolean // pasek przebiegu nabożeństwa nad scenami (domyślnie schowany)
  runAt?: { svc: string, key: string } // przebieg: punkt, który trwa (zostaje po ponownym uruchomieniu)
  camInput?: number // wejście ATEM z kamerą kamerzysty — sygnały i ramka na jego telefonie same
  camView?: boolean // podgląd dla kamerzysty na telefonie (WebRTC)
  camViewKey?: string
  myScenes?: MyScene[] // własne sceny (zapisane z podglądu)
  sceneBar?: string[] // które sceny są na pasku i w jakiej kolejności (klawisze F1–F10)
  sceneText?: SceneText // treść scen: odpowiedź, wieczerza, tytuł części…
  boardLook?: { bg: string, c1: string, c2: string, image: string, dim: number, ink?: string, draw?: boolean, accent?: string } // tło „Wieczerzy” i „Tytułu części”
  lyricsWhole?: boolean // napisy pieśni wers pod wersem, jak na slajdzie (domyślnie łączone w dwie linie)
  sceneThumbs?: boolean // pasek scen: miniatury (domyślnie) albo same napisy
  ovlMore?: boolean // Nakładki: pokazane też rzadziej używane (Modlitwa, PIP, Baner, Kod QR)
  chatDock?: boolean // czat przypięty obok pulpitu (zamiast pływającego okienka)
  propsFolded?: boolean // Rzutnik: prawy panel ustawień zwinięty — więcej miejsca na podgląd i slajdy
  launchMode?: string // jak uruchamiać aplikację: 'stream' | 'display' | 'full'; puste — pytaj przy starcie
  projectorIp?: string // adres IP rzutnika Epson (połączenie ręczne w iProjection)
  cfgTab?: string // otwarta zakładka Ustawień nadawania
  encNative?: boolean // raz przestawiono koder na natywny (domyślny)
  streamEncoder?: string // koder studia: 'native' (domyślny) | 'gpu' (przeglądarka) | 'nvenc' | 'qsv' | 'amf' | 'x264' (FFmpeg)
  gpuBench?: { q: string, fps: number, lost: number, lost720?: number, error?: string, name?: string, enc?: string, v?: number } // ostatni test karty graficznej
  mediaOpen: boolean
  screenShare: boolean // ten komputer wysyła obraz rzutnika przez sieć
  screenRemote: boolean // stream odbiera obraz rzutnika przez sieć
  deviceId: string
  streamProjector: string // klucz rzutnika, z którego stream bierze obraz
  studioLocalProjector: boolean
  cueFolded: boolean
  svcFolded: boolean
  railFolded: boolean
  deskLayout?: 'classic' | 'cols' // studio: podgląd i wizja nad ustawieniami albo w kolumnie po lewej
  donateInit: boolean
  studioHidden: string[]
  studioOrder?: string[] // kolejność ogłoszeń w pętli (id); nowe dochodzą na koniec
  annSource?: string // materiał z Biblioteki Streamu zamiast ogłoszeń na scenach ('' — ogłoszenia z aplikacji)
  annSourceBy?: Record<string, string> // to samo osobno dla sceny: countdown, life, loop (pętla ogłoszeń); brak klucza — annSource
  studioExtra?: { id: string; title: string; pic?: string; text?: string }[] // własne ogłoszenia tylko na transmisję, na tym komputerze
  studioSlideSec: number
  // wygląd sceny „Odliczanie”: tło, napis nad zegarem, podpis (tylko przy zegarze na środku), układ, przyciemnienie grafiki (0–80)
  // układ: top, center, split, poster, bar, minimal; zegar: blob, bubble, pill, flip, plain; w środku: ogłoszenia albo napis (sub)
  cdLook?: { ink?: string, outline?: string, draw?: boolean, done?: string, brand?: string, foot?: string, bg: string, c1: string, c2: string, image: string, dim: number, title: string, sub: string, layout: string, timer: string, accent: string, show: 'ann' | 'text', photo?: string }
  // wygląd sceny „Koniec”: tło (jak w odliczaniu), układ: karta z kafelkami, obok siebie, duży napis
  // baner na kamerze: styl (frame — ramka, band — pasek, card — karta w rogu), kolor, napisy, kod QR (all, bank, youtube, spotify, link, none)
  banner?: { style: string, color: string, title: string, sub: string, note: string, qr: string, link: string, pic?: string, place?: string }
  bannerQueue?: { id: string, style: string, color: string, title: string, sub: string, note: string, qr: string, link: string, pic?: string, place?: string }[] // kolejka banerów (slajdy w kółko)
  bannerCycle?: boolean // przełączaj banery z kolejki w kółko
  bannerSec?: number // co ile sekund następny baner
  healthFolded?: boolean // statystyki transmisji w prawej kolumnie — zwinięte do samej oceny
  endLook?: { ink?: string, outline?: string, draw?: boolean, brand?: string, bg: string, c1: string, c2: string, image: string, dim: number, title: string, sub: string, layout: 'rock' | 'cards' | 'side' | 'center' | 'image', pic?: string }
  donateAccount: string
  donatePhone: string
  donateName: string
  donateTitle: string
  streamLyrics: 'local' | 'online' | 'none' | string
  streamLyricsKey: string
  prayerInk?: string
  prayerOutline?: string
  prayerStyle?: string
  prayerHead?: string
  prayerText?: string // nakładka „Modlitwa”: napis i podpis
  prayerSub?: string
  prayerLink?: string // kod QR do strony z prośbami modlitewnymi
  prayerLinkLabel?: string
  prayerTextSize?: number // rozmiar napisów modlitwy (80–130%)
  prayerTx?: Record<string, { dx?: number, dy?: number, s?: number, c?: string, ls?: number, f?: string, b?: boolean, i?: boolean, u?: boolean, o?: number, sh?: boolean }> // napisy modlitwy przesunięte i zmienione w Przygotowaniu
  prayerTexts?: { id: string, str: string, x: number, y: number }[] // własne pola tekstowe modlitwy
  musicList: { id: string; name: string; path: string; title?: string; artist?: string; link?: string; yt?: string }[] // podkład muzyczny na transmisji (title, artist, link — do plakietki; puste: z nazwy pliku; yt — film z YouTube zamiast pliku)
  qrLook?: any // nakładka „Kod QR” (preset)
  verseLook?: any // wygląd nakładki „Werset” (preset)
  verseBible?: number // przekład nakładki „Werset”: 0 główny, 1 drugi
  dockPos?: { x: number, y: number } // mały podgląd i wizja (po przewinięciu pulpitu): miejsce po przeciągnięciu
  chatPos?: { x: number; y: number; w: number; h: number } // okienko czatu na pulpicie streamu
  musicVolume: number // 0–1
  musicDuck?: boolean // ściszanie podkładu pod mową
  musicDuckInit?: boolean // domyślne włączenie ściszania już zrobione (1.5.42)
  musicDuckDb?: number // próg mikrofonu w dB
  musicLoop: boolean // lista w kółko (po ostatnim utworze znowu pierwszy)
  musicShuffle?: boolean // losowa kolejność
  streamLines: number // napisy dla streamu: najwyżej tyle linijek naraz (0 — cała zwrotka)
  streamPartMode: 'keys' | 'auto'
  streamLineSec: number
  camLayout: 'grid' | 'big' | 'row' | 'column' | 'one'
  camLabels: boolean
  deletedSongs: Record<string, number> // id → czas usunięcia
  libraryTrash?: { item: any, extras?: any[], refs?: { loop: string, i: number, entry: any }[], at: number }[] // kosz Biblioteki
  songStyle: TextStyle
  libSplit?: boolean // biblioteki Rzutnika i Streamu rozdzielone (jednorazowe przeniesienie napisów streamu)
  sharedLayout?: number // wersja układu folderu wspólnego (przenoszenie starych zapisów)
}
