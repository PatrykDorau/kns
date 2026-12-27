<script setup lang="ts">
import { ref } from 'vue'
import Icon from './Icon.vue'
import { ask } from '@/utils/ask'
import { bibleNow, bibleOwn, bibles, dropBible, importBible, settings } from '@/stores'

// Wybór przekładu (wspólny dla Rzutnika i Streamu) z dodawaniem i usuwaniem własnych. Przekład SNP: wydawca daje go bezpłatnie
// na swojej stronie — tam się go pobiera, a tu wczytuje, raz na tym komputerze.
const SNP = 'https://feib.pl/product/stare-i-nowe-przymierze-na-androida-program-mysword/'
const open = ref(false), error = ref(''), busy = ref(false)
function pick(e: Event) {
  const el = e.target as HTMLSelectElement
  if (el.value === '+') { el.value = bibleNow.value?.name || ''; error.value = ''; open.value = true } else settings.bibleName = el.value
}
async function load() {
  error.value = ''; busy.value = true
  try { const d = await importBible(); if (d) { settings.bibleName = d.name; open.value = false } } catch (e) { error.value = (e as Error).message.replace(/^Error invoking.*?Error: /, '') } finally { busy.value = false }
}
async function remove(i: number) { if (await ask('Usunąć przekład „' + bibleOwn.value[i].name + '” z tego komputera?', { ok: 'Usuń', danger: true })) await dropBible(i as 0 | 1) }
</script>

<template>
  <label class="fld bs"><span>Przekład</span><select :value="bibleNow?.name" @change="pick">
    <option v-for="b in bibles" :key="b.name" :value="b.name">{{ b.name }}</option>
    <option value="+">Dodaj przekład, np. SNP…</option>
  </select></label>
  <Teleport to="body">
    <div v-if="open" class="overlay bs-ov" @click.self="open = false" @keydown.esc.stop="open = false">
      <div class="modal bs-box" role="dialog" aria-modal="true" aria-label="Dodaj przekład Biblii">
        <div class="modal-head"><h3>Dodaj przekład</h3><button class="iconbtn" aria-label="Zamknij" @click="open = false"><Icon name="x" /></button></div>
        <h4>Stare i Nowe Przymierze (SNP)</h4>
        <p>Wydawca, Ewangeliczny Instytut Biblijny, udostępnia ten przekład bezpłatnie. Na jego stronie dodaj moduł „MySword” do koszyka (0 zł) i pobierz plik. Potem wczytaj go tutaj, także jako .zip.</p>
        <div class="bs-btns"><a class="button" :href="SNP" target="_blank" rel="noopener"><Icon name="link" />Otwórz stronę wydawcy</a>
          <button class="primary" :disabled="busy || (!!bibleOwn[0] && !!bibleOwn[1])" @click="load"><Icon name="import" />{{ busy ? 'Wczytuję…' : 'Wczytaj plik' }}</button></div>
        <p class="note">Tak samo wczytasz inny przekład: MySword, e-Sword, MyBible, OpenSong albo Zefania XML.</p>
        <p v-if="error" class="note bad" role="alert">{{ error }}</p>
        <template v-if="bibleOwn[0]">
          <h4>Na tym komputerze</h4>
          <ul><template v-for="(o, i) in bibleOwn" :key="i"><li v-if="o"><span>{{ o.name }}</span><button class="iconbtn" :title="'Usuń: ' + o.name" :aria-label="'Usuń: ' + o.name" @click="remove(i)"><Icon name="trash" /></button></li></template></ul>
          <p v-if="bibleOwn[1]" class="note">Mieszczą się dwa własne przekłady. Żeby dodać następny, usuń jeden z nich.</p>
        </template>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.bs select { min-width: 210px; }
.bs-ov { z-index: 80; }
.bs-box { width: min(520px, 100%); }
.bs-box h4 { margin: 14px 0 4px; font-size: 15px; } .bs-box p { margin: 0 0 12px; font-size: 14px; line-height: 1.5; }
.bs-btns { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.bs-btns > * { display: inline-flex; align-items: center; gap: 7px; }
.button { padding: 8px 14px; border-radius: 10px; background: var(--panel3); color: var(--text); font-size: 14px; font-weight: 600; text-decoration: none; }
.button:hover { background: color-mix(in srgb, var(--panel3) 80%, var(--text)); }
.bs-box ul { display: grid; gap: 4px; margin: 0 0 10px; padding: 0; list-style: none; }
.bs-box li { display: flex; align-items: center; justify-content: space-between; padding: 4px 4px 4px 12px; border-radius: 10px; background: var(--panel2); font-size: 14px; }
</style>
