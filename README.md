<div align="center">

# Kościół Na Skale

**Rzutnik, transmisja na YouTube i życie kościoła w jednej aplikacji.**

Aplikacja na komputer (Windows, Electron) dla technicznych służb niedzielnych<br>
oraz aplikacja na telefon (strona PWA) dla całej wspólnoty.

![Vue 3](https://img.shields.io/badge/Vue-3-42b883?logo=vuedotjs&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-Windows-47848f?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ecf8e?logo=supabase&logoColor=white)
![Netlify](https://img.shields.io/badge/Netlify-PWA-00c7b7?logo=netlify&logoColor=white)

</div>

---

## Co jest w środku

| Część | Dla kogo | Gdzie działa |
|---|---|---|
| **Rzutnik** | obsługa rzutnika | aplikacja na komputer, drugi ekran |
| **Stream** | realizator transmisji | aplikacja na komputer, YouTube |
| **Aplikacja kościoła** | członkowie, liderzy, rada, administracja | telefon i przeglądarka (`web/`) |
| **Strony bez konta** | goście, kaznodzieja, zespół | kod QR / adres w przeglądarce |

### 🖥️ Rzutnik

- Pieśni z akordami, wersety, zdjęcia, filmy, prezentacje (PowerPoint, PDF) i pętle ogłoszeń na drugim ekranie.
- Plan nabożeństwa wczytywany z aplikacji kościoła: kolejne pieśni, czytania, materiały.
- **Krok po kroku** — przewodnik po przygotowaniu do nabożeństwa: podświetla, co kliknąć, i sam sprawdza, co już działa.
- Podgląd i „na żywo” obok siebie, przenikanie, ukrywanie (`H`), zamrażanie (`F`), slajdy strzałkami.
- **Pieśń po śpiewie** — aplikacja słucha zespołu (lokalnie, whisper.cpp) i podpowiada pieśń z bazy, na życzenie włącza ją sama; na próbie zapisuje kolejność pieśni i zwrotek, którą można poprawić i ustawić na liście.
- **Ekran sceny** (`/scena`) dla kaznodziei i zespołu: bieżąca i następna zwrotka, zegar, czas kazania, wiadomości od technika.
- **Pilot kaznodziei** (`/pilot`) — telefon przełącza slajdy prezentacji.
- Powiadomienia na rzutniku: wezwanie rodzica z Kids Clubu, ekran pytań (Q&A).

### 🎥 Stream

- Studio bez OBS: sceny (Kamera, Rzutnik, Odliczanie, Materiał, Życie kościoła, Koniec, Dwa okna), podgląd i wizja, przejścia.
- Nakładki: pasek mówcy, werset, modlitwa, baner, kod QR z własnym linkiem, napisy pieśni, „Teraz gra”, okienka PIP.
- Nadawanie prosto na YouTube (natywny koder sprzętowy), nagrywanie kamery, miniatura i tytuł z planu nabożeństwa.
- **Przebieg nabożeństwa** — co trwa i co następne; jedno kliknięcie ustawia scenę, ujęcie i nakładki na podglądzie.
- Lista „Przed startem” z instrukcjami, zużycie CPU/GPU/RAM.
- **Ekran kamerzysty** (`/kamerzysta`) — na telefonie podgląd wizji ATEM i ramka „jesteś na wizji”, sama według ATEM.
- Materiały z Rzutnika trafiają do Streamu same (bezpośrednio w sieci lokalnej albo przez Dysk Google).

### 📱 Aplikacja kościoła (`web/`)

- **Podstawowe:** kalendarz z zapisami, plan nabożeństw, ogłoszenia, ankiety, wydawka, prośby do prowadzącego.
- **Wspólnota:** służby i grafik z potwierdzeniami, zadania, Kids Club, ASB, grupki domowe, mapa, post i modlitwa (zapisy i intencje), cele wsparcia, głosowania, sprawozdania rady.
- **Narzędzia:** baza pieśni, materiały, finanse służb, tłumaczenie na żywo, kody QR z terminem ważności, publiczna strona linków (`/linki`), szablony, wiadomości.
- **Administracja:** osoby i role, linki i dane do wpłat w jednym miejscu, moduły (włączanie, dostęp dla służb, ról i osób, wyciszanie powiadomień).
- Powiadomienia push, działanie offline (service worker), logowanie kontem Google.

---

## Architektura

```
┌─────────────────────┐        ┌──────────────────────┐
│  Komputer (Electron)│        │  Telefon / przeglądarka│
│  Rzutnik · Stream   │        │  web/ (Vite + Vue, PWA)│
└─────────┬───────────┘        └───────────┬──────────┘
          │      Supabase (Postgres, RPC, RLS)       │
          └──────────────┬───────────────────────────┘
                         │
        Netlify (strona + funkcje: push, kalendarz, przypomnienia)
                         │
         Dysk Google (pliki materiałów) · YouTube (transmisja)
```

- Dane trzyma **Supabase**; aplikacje rozmawiają z bazą przez funkcje RPC, a uprawnienia sprawdza baza (RLS, `module_ok`).
- Pliki (materiały, prezentacje, zdjęcia) leżą na **Dysku Google** kościoła.
- **Netlify** buduje i publikuje `web/` po każdym `git push` na `main` oraz uruchamia funkcje z `netlify/functions`.

## Struktura repozytorium

```
src/
  main/          proces główny Electron: okna, rzutnik, YouTube, koder, ATEM, nagrywanie
  preload/       most między oknem a procesem głównym
  renderer/      interfejs Rzutnika i Streamu (Vue 3 + TypeScript)
native/
  kns-encoder/   natywny koder wideo (moduł .node)
web/
  src/           aplikacja kościoła (widoki, komponenty, usługi, style)
  public/        service worker, ikony, strony bez konta (scena, pilot, pytania, słuchaj…)
supabase/        migracje SQL (tabele, funkcje RPC, uprawnienia) i testy bazy
netlify/         funkcje serwerowe (push, kalendarz, przypomnienia)
tests/           testy end-to-end aplikacji na komputer (ukryte okna, bez prawdziwych usług)
skrypty/         budowanie, testowa baza w przeglądarce, skrypty Google Apps Script
```

## Uruchomienie

```bash
npm install

# aplikacja na komputer (Vite + Electron, przeładowanie na żywo)
npm run dev

# aplikacja kościoła w przeglądarce
npm run dev:web
```

### Tryb testowy strony (bez Google i Supabase)

```bash
npx vite --config web/vite.config.mjs --mode baza --port 5184
```

Prawdziwy schemat bazy uruchamia się w przeglądarce (PGlite) z migracji z `supabase/`, a logowanie jest udawane. Szczegóły w `web/vite.config.mjs` i `skrypty/test-ui/udawana-baza.js`.

## Sprawdzanie i budowanie

```bash
npm run typecheck      # komputer + strona
npm run build          # interfejs i proces główny
npm run build:native   # natywny koder (przed instalatorem)
npm run build:web      # strona → web/dist
npm run dist           # instalator i wersja przenośna → release/
```

## Wymagania i wskazówki

- Windows 10/11; rzutnik jako drugi ekran w trybie „Rozszerz” (`Win` + `P`).
- PowerPoint najwierniej importuje się z zainstalowanym PowerPointem albo LibreOffice; bez nich działa wbudowany, przybliżony czytnik.
- Pilot, ekran sceny i sygnały dla kamerzysty działają w sieci lokalnej — zezwól aplikacji w Zaporze Windows (porty 8765 i 8766).
- Kamera przez USB (np. ATEM Mini): Windows daje obraz zwykle jednemu programowi naraz — w ustawieniach kamery można włączyć jednoczesne używanie.

## Konfiguracja

- `web/src/services/config.ts` — klient OAuth Google, folder aplikacji na Dysku, adres Supabase (klucz publiczny).
- Sekrety (klucze powiadomień, klucze serwerowe) **nie** trafiają do repozytorium — ustawia się je w Netlify i Supabase.

---

<div align="center">
<sub>Tworzone dla Kościoła Na Skale z pomocą Claude Code.</sub>
</div>
