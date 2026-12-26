<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { bibles, loadBible, settings } from '@/stores'
import { CAM_SRC, autoText, sceneText, setText, stepPoint, studio, toPoints } from '@/services/studio'
import { BOARD_LOOK } from '@/services/studio/boards'
import { parseRef, passage, refLabel } from '@/services/bible'
import { useDesk } from '@/composables/stream/useStreamDesk'
import LookBg from './LookBg.vue'

// Treść sceny z podglądu: punkty kazania, slajd i kaznodzieja, odpowiedź, wieczerza, tytuł części, przerwa.
const { service, pipSources } = useDesk()
const slideSources = computed(() => (pipSources.value as string[][]).filter(x => x[0] !== CAM_SRC))
const sc = computed(() => studio.preview.scene), auto = computed(autoText)
const points = computed(() => sceneText('points')), duo = computed(() => sceneText('duo', studio.preview)), reply = computed(() => sceneText('reply', studio.preview))
const supper = computed(() => sceneText('supper', studio.preview)), title = computed(() => sceneText('title', studio.preview)), brk = computed(() => sceneText('break', studio.preview))
const val = (e: Event) => (e.target as HTMLInputElement).value
if (!settings.boardLook) settings.boardLook = { ...BOARD_LOOK }
const boardLook = computed(() => settings.boardLook!)

// punkty: na wizji liczy się lista, która tam poszła
const onAir = computed(() => studio.program.scene === 'points')
const live = computed(() => (onAir.value ? sceneText('points', studio.program) : points.value))
const raw = ref(points.value.list.join('\n'))
// poprawka w tekście nie cofa pokazanych punktów; nowa lista (z innego nabożeństwa) zaczyna od zera
const svcId = computed(() => service.value?.id || ''), old = computed(() => points.value.list.length > 0 && !!settings.sceneText?.svc && settings.sceneText.svc !== svcId.value)
function savePoints() { const list = toPoints(raw.value); setText('points', { list, n: old.value ? 0 : Math.min(points.value.n, list.length) }); settings.sceneText = { ...settings.sceneText, svc: svcId.value } }
function clearPoints() { raw.value = ''; setText('points', { list: [], n: 0 }) }

// wieczerza: tekst z Biblii po wpisaniu odnośnika
const refErr = ref('')
onMounted(() => { loadBible() })
async function fromBible(e: Event) {
  const v = val(e).trim(), r = parseRef(v)
  setText('supper', { ref: v }); refErr.value = ''
  if (!r) return
  await loadBible()
  const verses = passage(bibles.value.find(b => b.name === settings.bibleName) || bibles.value[0], r)
  if (verses.length) setText('supper', { ref: refLabel(r.book, verses), text: verses.map(x => x.text).join(' ') }); else refErr.value = 'Nie ma takiego fragmentu w tym przekładzie.'
}
</script>

<template>
  <div class="sct">
    <template v-if="sc === 'points'">
      <div class="sct-step">
        <button class="iconbtn" :disabled="live.n <= 0" title="Schowaj ostatni punkt (Shift + P)" aria-label="Schowaj ostatni punkt" @click="stepPoint(-1)"><Icon name="left" /></button>
        <button class="primary" :disabled="live.n >= live.list.length" title="Klawisz P" @click="stepPoint(1)">Następny punkt <kbd>P</kbd></button>
        <span role="status">{{ live.list.length ? live.n + ' z ' + live.list.length : 'Brak punktów' }}<template v-if="onAir && live.list.length"> · widzowie widzą zmianę od razu</template></span>
      </div>
      <p v-if="old" class="note">To punkty z poprzedniego nabożeństwa. <button class="linkbtn" @click="clearPoints">Wyczyść</button></p>
      <label>Punkty, każdy w nowej linii<textarea v-model="raw" rows="5" placeholder="Wklej punkty od kaznodziei" @input="savePoints"></textarea></label>
      <label>Tytuł<input :value="points.title" :placeholder="auto.title ? 'Z planu: ' + auto.title : 'Tytuł kazania'" @input="setText('points', { title: val($event) })"></label>
      <label class="sct-shift">Kadr kamery<input type="range" min="-100" max="100" step="5" :value="points.shift" aria-label="Przesunięcie kadru kamery" @input="setText('points', { shift: +val($event) })"></label>
    </template>
    <template v-else-if="sc === 'duo'">
      <label>Duże okno<select :value="duo.src" @change="setText('duo', { src: val($event) })"><option v-for="[id, n] in slideSources" :key="id" :value="id">{{ n }}</option></select></label>
      <label>Kaznodzieja<select :value="duo.side" @change="setText('duo', { side: val($event) })"><option value="right">z prawej</option><option value="left">z lewej</option></select></label>
      <label class="sct-shift">Kadr kamery<input type="range" min="-100" max="100" step="5" :value="duo.shift" aria-label="Przesunięcie kadru kamery" @input="setText('duo', { shift: +val($event) })"></label>
    </template>
    <template v-else-if="sc === 'reply'">
      <label>Nagłówek<input :value="reply.head" @input="setText('reply', { head: val($event) })"></label>
      <label>Zdanie<input :value="reply.text" @input="setText('reply', { text: val($event) })"></label>
      <label>Link do kodu QR<input :value="reply.link" :placeholder="settings.prayerLink ? 'Jak w Modlitwie: ' + settings.prayerLink : 'np. strona z formularzem'" @input="setText('reply', { link: val($event) })"></label>
      <label>Podpis pod kodem<input :value="reply.label" @input="setText('reply', { label: val($event) })"></label>
      <label class="sct-shift">Kadr kamery<input type="range" min="-100" max="100" step="5" :value="reply.shift" aria-label="Przesunięcie kadru kamery" @input="setText('reply', { shift: +val($event) })"></label>
      <p v-if="!reply.link && !settings.prayerLink" class="note">Bez linku widać sam napis, bez kodu QR.</p>
    </template>
    <template v-else-if="sc === 'supper'">
      <label>Nagłówek<input :value="supper.title" @input="setText('supper', { title: val($event) })"></label>
      <label>Odnośnik<input :value="supper.ref" placeholder="np. 1 Kor 11,24" title="Po wpisaniu odnośnika tekst wczyta się z Biblii" @change="fromBible"></label>
      <p v-if="refErr" class="note bad">{{ refErr }}</p>
      <label>Tekst<textarea :value="supper.text" rows="3" @input="setText('supper', { text: val($event) })"></textarea></label>
    </template>
    <template v-else-if="sc === 'title'">
      <label>Część<input :value="title.head" placeholder="np. Kazanie" @input="setText('title', { head: val($event) })"></label>
      <label>Tytuł<input :value="title.title" :placeholder="/kazanie/i.test(title.head) && auto.title ? 'Z planu: ' + auto.title : ''" @input="setText('title', { title: val($event) })"></label>
      <label>Podpis<input :value="title.sub" :placeholder="/kazanie/i.test(title.head) && auto.sub ? 'Z planu: ' + auto.sub : ''" @input="setText('title', { sub: val($event) })"></label>
    </template>
    <template v-else-if="sc === 'break'">
      <label>Napis<input :value="brk.title" @input="setText('break', { title: val($event) })"></label>
      <label>Podpis<input :value="brk.sub" @input="setText('break', { sub: val($event) })"></label>
      <p class="note">Na tej scenie widzowie nie słyszą dźwięku. Przycisk „Przerwa” obok „Na wizję” włącza ją od razu.</p>
    </template>
  </div>
  <LookBg v-if="sc === 'supper' || sc === 'title'" :look="boardLook" />
  <LookBg v-if="sc === 'duo' && settings.splitLook" :look="settings.splitLook" dark />
</template>

<style scoped>
.sct { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px 14px; margin-bottom: 10px; }
.sct label { display: grid; align-content: start; gap: 4px; margin: 0; font-size: 12.5px; color: var(--muted); }
.sct label:has(textarea), .sct-step, .sct .note { grid-column: 1 / -1; }
.sct textarea { width: 100%; resize: vertical; font: inherit; font-size: 14px; line-height: 1.45; }
.sct .note { margin: 0; }
.sct-step { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.sct-step span { font-size: 13px; }
.sct-step kbd { margin-left: 4px; padding: 0 5px; border: 1px solid currentColor; border-radius: 4px; font-size: 11px; opacity: .7; }
</style>
