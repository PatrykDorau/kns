<script setup lang="ts">
import { ask } from '@/utils/ask'
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { api, flush, output, remoteUrl, settings, uid } from '@/stores'
import { share } from '@/services/screenShare'
import { mirrorOut } from '@/services/projectorMirror'
// przesyłanie bezpośrednie: komputer ze Streamem włączony / wyłączony z wysyłania
const togglePeer = (id: string, on: boolean) => { const l = settings.mirrorBlock || []; settings.mirrorBlock = on ? l.filter(x => x !== id) : [...l.filter(x => x !== id), id] }
import { focusOnce } from '@/utils/dom'
import ProjectorLink from './ProjectorLink.vue'
import { kidsOnScreen, kidsTest, testKidsCalls } from '@/stores/kidsCalls'

const props = defineProps<{ start?: string }>() // zakładka na start (np. z „Krok po kroku”)
const emit = defineEmits(['close'])
const message = ref('')
// zakładki ustawień
const TABS = [['proj', 'monitor', 'Połączenie z rzutnikiem'], ['stream', 'link', 'Dla streamu'], ['display', 'monitor', 'Obraz i pliki'], ['remote', 'gear', 'Pilot w telefonie'], ['backup', 'folder', 'Kopia biblioteki']]
const tab = ref(props.start || 'stream')
// Przez internet: adres z kluczem tego komputera (Stream na drugim laptopie, w dowolnej sieci).
const onlineLink = computed(() => 'https://kns-nabo.netlify.app/napisy?k=' + settings.lyricsKey)
async function newLyricsKey() {
  if ((await ask('Nowy klucz — stary adres przestanie działać. Kontynuować?'))) settings.lyricsKey = uid() + uid() + uid()
}
const copied = ref<string | false>(false)
async function copyLyrics(text) { await navigator.clipboard.writeText(text); copied.value = text; setTimeout(() => { if (copied.value === text) copied.value = false }, 1500) }

async function exportBackup() {
  await flush()
  const res = await api.exportBackup()
  if (res.dir) message.value = 'Kopia zapisana w: ' + res.dir
}
async function importBackup() {
  await flush()
  const res = await api.importBackup()
  if (res.error) message.value = res.error
  // Dane na dysku zostały podmienione — wczytujemy aplikację od nowa.
  else if (res.ok) location.reload()
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')" @keydown.esc="emit('close')">
    <div class="modal st-modal" role="dialog" aria-modal="true" aria-label="Ustawienia aplikacji">
      <div class="modal-head">
        <h3>Ustawienia aplikacji</h3>
        <button class="iconbtn" aria-label="Zamknij" :ref="focusOnce" @click="emit('close')"><Icon name="x" /></button>
      </div>
      <div class="st-body">
        <nav class="st-nav" aria-label="Części ustawień">
          <button v-for="[id, ic, name] in TABS" :key="id" :class="{ on: tab === id }" :aria-current="tab === id ? 'page' : null" @click="tab = id"><Icon :name="ic" />{{ name }}</button>
        </nav>

        <div class="st-pane">
          <!-- połączenie z rzutnikiem Epson (iProjection): diagnoza i połączenie ręczne po adresie IP -->
          <ProjectorLink v-if="tab === 'proj'" />
          <!-- Dla streamu: obraz rzutnika i napisy na laptop ze streamem -->
          <template v-if="tab === 'stream'">
            <h4>Dla streamu</h4>
            <p class="st-help">Laptop ze streamem dostaje stąd obraz i napisy pieśni. Ten komputer pojawi się tam na liście sam.</p>
            <div class="st-card">
              <div class="st-row">
                <span class="st-txt"><b>Materiały dla Streamu (zalecane) <InfoTip>Stream pokazuje to samo co rzutnik — zdjęcia, filmy, prezentacje, teksty i pieśni — z własnej kopii, w pełnej jakości. Pliki idą w tle bezpośrednio do laptopa ze streamem albo przez Dysk Google, a w trakcie pokazu przez internet idzie tylko „co pokazać”. Lżejsze i pewniejsze niż obraz ekranu; film na Streamie bez dźwięku (dźwięk z konsoli).</InfoTip></b><small>Stream pokazuje to samo co rzutnik, z własnej kopii. Zostaw włączone.</small></span>
                <input v-model="settings.mirrorStream" class="sw" type="checkbox" aria-label="Materiały dla Streamu">
              </div>
              <div v-if="settings.mirrorStream && !settings.mirrorDirect && !settings.mirrorDrive" class="st-row sub"><span class="st-pill bad">Obie drogi wyłączone — Stream dostanie tylko teksty i pieśni</span></div>
              <div v-if="settings.mirrorStream && settings.mirrorDrive" class="st-row sub" role="status">
                <span :title="mirrorOut.errorHint" :class="['st-pill', mirrorOut.error ? 'bad' : mirrorOut.live || mirrorOut.sending ? 'wait' : 'ok']">{{ mirrorOut.error || (mirrorOut.live ? 'Wysyłam to, co na rzutniku: ' + mirrorOut.live.label + ' — ' + mirrorOut.live.pct + '%' : mirrorOut.sending ? 'Wysyłam bibliotekę: ' + mirrorOut.sending.label + ' — ' + mirrorOut.sending.pct + '% (zostało ' + mirrorOut.sending.left + ')' : mirrorOut.peers.some(pe => pe.state === 'połączony') ? 'Dysk w rezerwie — pliki idą bezpośrednio' : 'Wszystko wysłane na Dysk') }}</span>
              </div>
              <div class="st-row">
                <span class="st-txt"><b>Obraz rzutnika <InfoTip>Cały ekran rzutnika (PowerPoint, strona, wszystko) — tylko na to, czego nie ma w materiałach. Bez dźwięku. W Stream: scena „Rzutnik”.</InfoTip></b><small>Cały ekran, gdy pokazujesz coś spoza Biblioteki.</small></span>
                <input v-model="settings.screenShare" class="sw" type="checkbox" aria-label="Udostępniaj obraz rzutnika">
              </div>
              <div v-if="settings.screenShare" class="st-row sub">
                <span :class="['st-pill', share.error ? 'bad' : share.viewers ? 'ok' : 'wait']">{{ share.error || (!output.open ? 'Obraz ruszy po „Rozpocznij wyświetlanie”' : share.viewers ? 'Stream odbiera obraz' + (share.viewers > 1 ? ' (' + share.viewers + ')' : '') : 'Czekam na laptop ze streamem') }}</span>
              </div>
              <div class="st-row">
                <span class="st-txt"><b>Napisy pieśni</b><small>Bieżąca zwrotka — na transmisję w Stream. Wysyłane zawsze.</small></span>
                <span class="st-pill ok">zawsze</span>
              </div>
            </div>

            <details class="st-card st-more"><summary>Droga plików i adres rzutnika</summary>
              <div v-if="settings.mirrorStream" class="st-row sub">
                <span class="st-txt"><b>Bezpośrednio do Streamu <InfoTip>Prosto z tego komputera na laptop ze streamem — jedno przesłanie, bez Dysku i bez zajmowania internetu (najszybciej w tej samej sieci). Ma pierwszeństwo przed Dyskiem.</InfoTip></b><small>Najszybciej w tej samej sieci.</small></span>
                <input v-model="settings.mirrorDirect" class="sw" type="checkbox" aria-label="Przesyłanie bezpośrednio do Streamu">
              </div>
              <div v-if="settings.mirrorStream && settings.mirrorDirect" class="st-peers">
                <span v-if="!mirrorOut.peers.length" class="st-hint">Żaden komputer ze Streamem jeszcze się nie zgłosił. Pliki idą tylko do komputera, który w Stream ma wybrany ten rzutnik (Ustawienia nadawania → Rzutnik jest: Inny laptop).</span>
                <label v-for="pe in mirrorOut.peers" :key="pe.id" class="st-peer" :title="pe.blocked ? 'Ten komputer nie dostaje plików bezpośrednio' : 'Ten komputer dostaje pliki bezpośrednio'">
                  <input type="checkbox" :checked="!pe.blocked" :aria-label="'Wysyłaj bezpośrednio do: ' + pe.name" @change="togglePeer(pe.id, ($event.target as HTMLInputElement).checked)">
                  <span><b>{{ pe.name }}</b><small>{{ pe.blocked ? 'wyłączony — nie wysyłam' : pe.file ? 'wysyłam: ' + pe.file + ' — ' + pe.pct + '%' : pe.state }}</small></span>
                </label>
              </div>
              <div v-if="settings.mirrorStream" class="st-row sub">
                <span class="st-txt"><b>Przez Dysk Google <InfoTip>Gdy komputery są w różnych sieciach albo połączenie bezpośrednie nie przejdzie. Przy obu włączonych — tylko awaryjnie.</InfoTip></b><small>Gdy komputery są w różnych sieciach.</small></span>
                <input v-model="settings.mirrorDrive" class="sw" type="checkbox" aria-label="Przesyłanie przez Dysk Google">
              </div>
              <div v-if="settings.lyricsOnline || settings.screenShare || settings.mirrorStream" class="st-stack">
                <span class="st-lbl">Adres tego rzutnika (do wklejenia ręcznie w Stream)</span>
                <div class="st-copy"><input :value="onlineLink" readonly aria-label="Adres napisów" @focus="($event.target as HTMLInputElement).select()"><button class="small" @click="copyLyrics(onlineLink)"><Icon :name="copied === onlineLink ? 'check' : 'copy'" />{{ copied === onlineLink ? 'Skopiowano' : 'Kopiuj' }}</button><button class="small" title="Nowy adres — stary przestanie działać (Stream przejdzie na nowy sam)" @click="newLyricsKey">Nowy klucz</button></div>
                <span class="st-hint">Kto zna adres, widzi napisy (a z udostępnianiem — także obraz rzutnika). Nie publikuj go.</span>
              </div>
            </details>

            <!-- napisy w częściach: rzutnik — cała zwrotka, stream — po kilka linijek -->
            <div class="st-card">
              <div class="st-card-h"><span class="ic"><Icon name="text" /></span><span><b>Napisy na streamie w częściach</b><small>Rzutnik pokazuje całą zwrotkę, a na streamie napisy idą po kilka linijek — np. 5 linijek jako 3 + 2.</small></span></div>
              <div class="st-grid2">
                <label class="fld"><span>Najwyżej linijek naraz</span><select v-model.number="settings.streamLines"><option :value="0">cała zwrotka</option><option :value="2">2</option><option :value="3">3</option><option :value="4">4</option></select></label>
                <label class="fld"><span>Następna część</span><select v-model="settings.streamPartMode" :disabled="!settings.streamLines"><option value="keys">strzałką (rzutnik stoi)</option><option value="auto">sama, po czasie</option></select></label>
              </div>
              <div v-if="settings.streamLines && settings.streamPartMode === 'auto'" class="st-stack">
                <label class="fld"><span>Czas na linijkę</span><select v-model.number="settings.streamLineSec"><option v-for="s in [3, 4, 5, 6, 8]" :key="s" :value="s">{{ s }} s</option></select></label>
              </div>
              <p v-if="settings.streamLines" class="st-hint" style="padding:0 14px 12px">{{ settings.streamPartMode === 'auto' ? 'Druga część pojawia się sama po czasie zależnym od liczby linijek pierwszej; strzałka jak zwykle przechodzi do następnej zwrotki.' : 'Strzałka w dół najpierw zmienia tylko napisy na streamie (rzutnik zostaje na całej zwrotce), kolejna — przechodzi do następnej zwrotki.' }}</p>
            </div>
          </template>

          <!-- Obraz: przejścia i pliki -->
          <template v-else-if="tab === 'display'">
            <h4>Obraz i pliki</h4>
            <p class="st-help">Jak rzutnik zmienia obraz i gdzie trzyma pliki z Biblioteki.</p>
            <div class="st-card">
              <div class="st-row">
                <span class="st-txt"><b>Płynne przenikanie</b><small>Przy zmianie obrazu. Pętle mają własne ustawienie przejścia.</small></span>
                <input class="sw" type="checkbox" :checked="settings.fadeMs > 0" aria-label="Płynne przenikanie" @change="settings.fadeMs = ($event.target as HTMLInputElement).checked ? 350 : 0">
              </div>
              <div v-if="settings.fadeMs > 0" class="st-stack">
                <label for="gFade">Czas przejścia: {{ (settings.fadeMs / 1000).toLocaleString('pl') }} s</label>
                <input id="gFade" v-model.number="settings.fadeMs" type="range" min="100" max="3000" step="50">
              </div>
              <div class="st-row">
                <span class="st-txt"><b>Kopiuj pliki do aplikacji</b><small>Pliki w Bibliotece nie znikną po wyjęciu pendrive’a. Dotyczy plików dodawanych od teraz.</small></span>
                <input v-model="settings.copyFiles" class="sw" type="checkbox" aria-label="Kopiuj dodawane pliki">
              </div>
              <div class="st-row">
                <span class="st-txt"><b>Płynny podgląd filmu <InfoTip>Podgląd w panelu pokazuje film z rzutnika płynnie. Gdy rzutnik zacznie gubić klatki, wyłącza się sam — film na sali jest ważniejszy.</InfoTip></b><small>Podgląd w panelu bez zacięć.</small></span>
                <input class="sw" type="checkbox" :checked="settings.smoothPreview !== false" aria-label="Płynny podgląd filmu" @change="settings.smoothPreview = ($event.target as HTMLInputElement).checked">
              </div>
            </div>
            <!-- wezwania z Kids Club (moduł Kids Club w telefonie) -->
            <div class="st-card">
              <div class="st-row">
                <span class="st-txt"><b>Wezwania z Kids Club <InfoTip>Nauczyciel w module Kids Club (telefon) wzywa rodzica numerem. Tu pojawia się wyraźne powiadomienie z dźwiękiem, a Ty decydujesz, czy i gdzie pokazać na rzutniku nakładkę „Prosimy o odbiór dziecka”. Na stream nie trafia.</InfoTip></b><small>Numer rodzica z telefonu nauczyciela. Ty decydujesz, czy go pokazać.</small></span>
                <input class="sw" type="checkbox" :checked="settings.kidsCalls !== false" aria-label="Wezwania z Kids Club na rzutniku" @change="settings.kidsCalls = ($event.target as HTMLInputElement).checked">
              </div>
              <div v-if="settings.kidsCalls !== false" class="st-grid2">
                <label class="fld"><span>Miejsce domyślne</span><select v-model="settings.kidsPos"><option value="top">u góry, na środku</option><option value="top-left">u góry, z lewej</option><option value="top-right">u góry, z prawej</option><option value="bottom">na dole, na środku</option><option value="bottom-left">na dole, z lewej</option><option value="bottom-right">na dole, z prawej</option></select></label>
                <label>Sprawdzenie<button type="button" class="st-kids-test" @click="testKidsCalls">{{ kidsTest ? 'Próbne wezwanie czeka…' : 'Próbne wezwanie' }}</button></label>
              </div>
              <p v-if="settings.kidsCalls !== false && kidsOnScreen.length" class="st-hint" style="padding:0 14px 12px">Teraz na rzutniku: {{ kidsOnScreen.map(c => c.num).join(', ') }}</p>
            </div>
          </template>

          <!-- Pilot w telefonie -->
          <template v-else-if="tab === 'remote'">
            <h4>Pilot w telefonie</h4>
            <p class="st-help">Przyciski „Dalej”, „Wstecz” i „Ukryj” na telefonie — w tej samej sieci Wi-Fi.</p>
            <div class="st-card">
              <div class="st-row">
                <span class="st-txt"><b>Sterowanie z telefonu</b><small>Każdy, kto zna adres, może sterować obrazem.</small></span>
                <input v-model="settings.remote" class="sw" type="checkbox" aria-label="Sterowanie z telefonu">
              </div>
              <div v-if="remoteUrl" class="st-stack">
                <span class="st-lbl">Otwórz w telefonie</span>
                <div class="st-copy"><input :value="remoteUrl" readonly aria-label="Adres pilota" @focus="($event.target as HTMLInputElement).select()"><button class="small" @click="copyLyrics(remoteUrl)"><Icon :name="copied === remoteUrl ? 'check' : 'copy'" />{{ copied === remoteUrl ? 'Skopiowano' : 'Kopiuj' }}</button></div>
              </div>
            </div>
          </template>

          <!-- Kopia biblioteki -->
          <template v-else-if="tab === 'backup'">
            <h4>Kopia biblioteki</h4>
            <p class="st-help">Folder z Biblioteką, pieśniami i ustawieniami — do przeniesienia na inny komputer.</p>
            <div class="st-card">
              <div class="st-row"><span class="st-txt"><b>Zapisz kopię</b><small>Wybierz folder (np. pendrive).</small></span><button @click="exportBackup"><Icon name="folder" />Zapisz…</button></div>
              <div class="st-row"><span class="st-txt"><b>Wczytaj kopię</b><small>Zastępuje bibliotekę na tym komputerze.</small></span><button @click="importBackup"><Icon name="import" />Wczytaj…</button></div>
            </div>
            <p v-if="message" class="st-pill ok">{{ message }}</p>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.st-more summary { padding: 14px; cursor: pointer; font-weight: 600; }
</style>
