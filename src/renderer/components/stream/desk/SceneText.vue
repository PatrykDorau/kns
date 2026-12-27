<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import { computed, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { bibleNow, loadBible, settings } from '@/stores'
import { CAM_SRC, autoText, sceneText, setText, studio } from '@/services/studio'
import { BOARD_LOOK } from '@/services/studio/boards'
import { parseRef, passage, refLabel } from '@/services/bible'
import { useDesk } from '@/composables/stream/useStreamDesk'
import LookBg from './LookBg.vue'

// Treść sceny z podglądu: slajd i kaznodzieja, odpowiedź, wieczerza, tytuł części, przerwa.
const { pipSources } = useDesk()
const slideSources = computed(() => (pipSources.value as string[][]).filter(x => x[0] !== CAM_SRC))
const sc = computed(() => studio.preview.scene), auto = computed(autoText)
const duo = computed(() => sceneText('duo', studio.preview)), reply = computed(() => sceneText('reply', studio.preview))
const supper = computed(() => sceneText('supper', studio.preview)), title = computed(() => sceneText('title', studio.preview)), brk = computed(() => sceneText('break', studio.preview))
const val = (e: Event) => (e.target as HTMLInputElement).value
if (!settings.boardLook) settings.boardLook = { ...BOARD_LOOK }
const boardLook = computed(() => settings.boardLook!)

// wieczerza: tekst z Biblii po wpisaniu odnośnika
const refErr = ref('')
onMounted(() => { loadBible() })
async function fromBible(e: Event) {
  const v = val(e).trim(), r = parseRef(v)
  setText('supper', { ref: v }); refErr.value = ''
  if (!r) return
  await loadBible()
  const verses = passage(bibleNow.value, r)
  if (verses.length) setText('supper', { ref: refLabel(r.book, verses), text: verses.map(x => x.text).join(' ') }); else refErr.value = 'Nie ma takiego fragmentu w tym przekładzie.'
}
</script>

<template>
  <div class="sct">
    <template v-if="sc === 'duo'">
      <label class="fld"><span>Duże okno</span><select :value="duo.src" @change="setText('duo', { src: val($event) })"><option v-for="[id, n] in slideSources" :key="id" :value="id">{{ n }}</option></select></label>
      <label class="fld"><span>Kaznodzieja</span><select :value="duo.side" @change="setText('duo', { side: val($event) })"><option value="right">z prawej</option><option value="left">z lewej</option></select></label>
      <label class="sct-shift">Kadr kamery<input type="range" min="-100" max="100" step="5" :value="duo.shift" aria-label="Przesunięcie kadru kamery" @input="setText('duo', { shift: +val($event) })"></label>
    </template>
    <template v-else-if="sc === 'reply'">
      <label class="fld"><span>Nagłówek</span><input :value="reply.head" @input="setText('reply', { head: val($event) })"></label>
      <label class="fld"><span>Zdanie</span><input :value="reply.text" @input="setText('reply', { text: val($event) })"></label>
      <label class="fld"><span>Link do kodu QR</span><input :value="reply.link" :placeholder="settings.prayerLink ? 'Jak w Modlitwie: ' + settings.prayerLink : 'np. strona z formularzem'" @input="setText('reply', { link: val($event) })"></label>
      <label class="fld"><span>Podpis pod kodem</span><input :value="reply.label" @input="setText('reply', { label: val($event) })"></label>
      <label class="sct-shift">Kadr kamery<input type="range" min="-100" max="100" step="5" :value="reply.shift" aria-label="Przesunięcie kadru kamery" @input="setText('reply', { shift: +val($event) })"></label>
      <p v-if="!reply.link && !settings.prayerLink" class="note">Bez linku widać sam napis, bez kodu QR.</p>
    </template>
    <template v-else-if="sc === 'supper'">
      <label class="fld"><span>Nagłówek</span><input :value="supper.title" @input="setText('supper', { title: val($event) })"></label>
      <label class="fld"><span>Odnośnik</span><input :value="supper.ref" placeholder="np. 1 Kor 11,24" title="Po wpisaniu odnośnika tekst wczyta się z Biblii" @change="fromBible"></label>
      <p v-if="refErr" class="note bad">{{ refErr }}</p>
      <label class="fld"><span>Tekst</span><textarea :value="supper.text" rows="3" @input="setText('supper', { text: val($event) })"></textarea></label>
    </template>
    <template v-else-if="sc === 'title'">
      <label class="fld"><span>Część</span><input :value="title.head" placeholder="np. Kazanie" @input="setText('title', { head: val($event) })"></label>
      <label class="fld"><span>Tytuł</span><input :value="title.title" :placeholder="/kazanie/i.test(title.head) && auto.title ? 'Z planu: ' + auto.title : ''" @input="setText('title', { title: val($event) })"></label>
      <label class="fld"><span>Podpis</span><input :value="title.sub" :placeholder="/kazanie/i.test(title.head) && auto.sub ? 'Z planu: ' + auto.sub : ''" @input="setText('title', { sub: val($event) })"></label>
    </template>
    <template v-else-if="sc === 'break'">
      <label class="fld"><span>Napis</span><input :value="brk.title" @input="setText('break', { title: val($event) })"></label>
      <label class="fld"><span>Podpis</span><input :value="brk.sub" @input="setText('break', { sub: val($event) })"></label>
      <p class="note">Widzowie nie słyszą dźwięku. <InfoTip>Przycisk „Przerwa” obok „Na wizję” włącza tę scenę od razu.</InfoTip></p>
    </template>
  </div>
  <LookBg v-if="sc === 'supper' || sc === 'title'" :look="boardLook" />
  <LookBg v-if="sc === 'duo' && settings.splitLook" :look="settings.splitLook" dark />
</template>

<style scoped>
.sct { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px 14px; margin-bottom: 10px; }
.sct label { display: grid; align-content: start; gap: 4px; margin: 0; font-size: 12.5px; color: var(--muted); }
.sct label:has(textarea), .sct .note { grid-column: 1 / -1; }
.sct textarea { width: 100%; resize: vertical; font: inherit; font-size: 14px; line-height: 1.45; }
.sct .note { margin: 0; }
</style>
