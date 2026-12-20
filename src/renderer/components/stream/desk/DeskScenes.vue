<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { SCENES, clearSceneDefault, goScene, refreshThumbs, saveSceneDefault, sceneDefault, setScene, studio } from '@/services/studio'
import { settings } from '@/stores'
import Icon from '@/components/common/Icon.vue'
import SceneThumb from './SceneThumb.vue'
import { SCENE_KEYS } from '@/composables/stream/useDeskKeys'
// co robi scena — w podpowiedzi przycisku (wcześniej ramka z tekstem pod scenami)
const SCENE_HELP: Record<string, string> = {
  camera: 'Obraz z kamery (ATEM po USB). Napisy, pasek mówcy, modlitwa, PIP (materiał w okienku), grafika i baner — niżej, w „Nakładkach”.',
  projector: 'Obraz z rzutnika (przez sieć z laptopa przy rzutniku). Kamerę w okienku włączysz niżej, w „Nakładkach”.',
  countdown: 'Plansza przed nabożeństwem: zegar, ogłoszenia w środku (które i jak często — zakładka „Ogłoszenia”), na końcu „Zaraz zaczynamy”.',
  media: 'Materiał z Biblioteki na cały ekran — wybierz go niżej w Bibliotece („Na ekran”).',
  life: 'Kamera i jadące obok ogłoszenia, do tego najbliższe wydarzenia i kod QR. Na czas, gdy kamerzysta chodzi między ludźmi.',
  split: 'Dwa okna tej samej wielkości obok siebie — np. kamera i rzutnik. Co jest w którym oknie — pod scenami.',
  end: 'Podziękowanie z kodami QR (YouTube, Spotify) i numerem BLIK — dane do wsparcia w „Plansza końcowa” w prawej kolumnie.',
}


// Przyciski scen transmisji: zaznaczona — na podglądzie (zielona ramka), na wizji — czerwona.
// Miniatury (stałe obrazki, domyślnie) albo same napisy — przełącznik na końcu paska.
// Dwuklik: scena od razu na wizję z jej domyślnym wyglądem. Prawy przycisk: zapisz / usuń domyślny wygląd.
const thumbs = () => settings.sceneThumbs !== false
// Miniatury są stałe, ale po zmianie wyglądu (preset planszy, nakładki, tło, materiał na podglądzie) rysują się od nowa —
// raz, pół sekundy po ostatniej zmianie (bez pracy w tle, gdy nic się nie zmienia)
let redraw = 0
const looksKey = () => JSON.stringify([studio.preview, settings.cdLook, settings.endLook, settings.lifeLook, settings.lowerLook, settings.qrLook, settings.verseLook, settings.splitLook, settings.presetOn, settings.sceneDefaults])
watch(looksKey, () => { clearTimeout(redraw); redraw = window.setTimeout(() => refreshThumbs(), 500) })
onBeforeUnmount(() => clearTimeout(redraw))
const menu = ref<{ id: string, name: string, x: number, y: number } | null>(null)
function openMenu(e: MouseEvent, id: string, name: string) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  menu.value = { id, name, x: Math.min(r.left, innerWidth - 300), y: r.bottom + 6 }
}
function save() { const id = menu.value!.id; saveSceneDefault(id); refreshThumbs(id); menu.value = null }
function clear() { const id = menu.value!.id; clearSceneDefault(id); refreshThumbs(id); menu.value = null }
const tip = (id: string, name: string, key: string) => (studio.program.scene === id ? 'Na wizji · ' : '') + SCENE_HELP[id] + '\n\nKlik — na podgląd (' + key + '). Dwuklik — od razu na wizję' + (sceneDefault(id) ? ' z domyślnym wyglądem' : '') + '. Prawy przycisk — domyślny wygląd „' + name + '”.'
</script>

<template>
  <div class="desk-scenes" :class="{ thumbs: thumbs() }" role="group" aria-label="Sceny transmisji">
    <small class="desk-lbl desk-scenes-lbl">Sceny</small>
    <button v-for="([id, name], i) in SCENES" :key="id" class="sc" :class="{ on: studio.preview.scene === id, live: studio.program.scene === id }" :aria-pressed="studio.preview.scene === id" :title="tip(id, name, SCENE_KEYS[i])" @click="setScene(id)" @dblclick="goScene(id)" @contextmenu.prevent="openMenu($event, id, name)">
      <SceneThumb v-if="thumbs()" :id="id" />
      <span class="sc-name">{{ name }}</span><kbd class="scene-key">{{ SCENE_KEYS[i] }}</kbd>
      <i v-if="sceneDefault(id)" class="sc-def" title="Ma domyślny wygląd — dwuklik daje go od razu na wizję">★</i>
      <em v-if="thumbs() && studio.program.scene === id" class="sc-tag pg">WIZJA</em>
      <em v-else-if="thumbs() && studio.preview.scene === id && !studio.direct" class="sc-tag pv">PODGLĄD</em>
    </button>
    <button class="sc-mode" :aria-pressed="thumbs()" :title="thumbs() ? 'Same napisy — niższy pasek scen' : 'Miniatury scen'" :aria-label="thumbs() ? 'Pokaż same napisy scen' : 'Pokaż miniatury scen'" @click="settings.sceneThumbs = !thumbs()"><Icon :name="thumbs() ? 'text' : 'image'" /></button>
  </div>
  <Teleport to="body">
    <div v-if="menu" class="sc-menu-bg" @click="menu = null" @contextmenu.prevent="menu = null"></div>
    <div v-if="menu" class="sc-menu" role="menu" :aria-label="'Domyślny wygląd: ' + menu.name" :style="{ left: menu.x + 'px', top: menu.y + 'px' }">
      <b>Domyślny wygląd „{{ menu.name }}”</b>
      <button role="menuitem" :disabled="studio.preview.scene !== menu.id" @click="save"><Icon name="check" />Zapisz obecny podgląd</button>
      <small v-if="studio.preview.scene !== menu.id">Najpierw ustaw tę scenę na podglądzie z nakładkami, jakie chcesz.</small>
      <small v-else>Zapisze nakładki, okienka PIP i materiał z podglądu. Dwuklik na scenie da je od razu na wizję.</small>
      <button v-if="sceneDefault(menu.id)" role="menuitem" @click="clear"><Icon name="x" />Usuń domyślny</button>
    </div>
  </Teleport>
</template>

<style scoped>
.desk-scenes { grid-template-columns: repeat(7, minmax(0, 1fr)) 28px !important; }
.sc { position: relative; }
.sc-mode { display: grid; place-items: center; padding: 0 !important; min-width: 0; color: var(--muted); }
.sc-mode :deep(svg) { width: 15px; height: 15px; }
.desk-scenes.thumbs .sc { position: relative; display: block; padding: 0 !important; aspect-ratio: 16 / 9; overflow: hidden; border-width: 2px !important; background: #000; }
.desk-scenes.thumbs .sc.on { border-color: #3fbf6a !important; box-shadow: none; background: #000; }
.desk-scenes.thumbs .sc.live { border-color: #e5484d !important; box-shadow: none; }
.sc-thumb, .sc-thumb :deep(canvas) { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
.desk-scenes.thumbs .sc-name { position: absolute; left: 0; right: 0; bottom: 0; padding: 10px 6px 3px; background: linear-gradient(transparent, rgba(0, 0, 0, .85)); color: #fff; font-size: 11.5px; font-weight: 700; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.desk-scenes.thumbs .scene-key { position: absolute; right: 4px; bottom: 4px; margin: 0; color: #fff; opacity: .7; }
.desk-scenes.thumbs .sc .sc-name { padding-right: 26px; }
.sc-def { position: absolute; top: 2px; right: 4px; color: #f3c14b; font-style: normal; font-size: 12px; text-shadow: 0 1px 2px #000; }
.desk-scenes:not(.thumbs) .sc-def { top: 0; right: 3px; font-size: 10px; }
.sc-menu-bg { position: fixed; inset: 0; z-index: 950; }
.sc-menu { position: fixed; z-index: 951; display: grid; gap: 6px; width: 280px; padding: 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel2); box-shadow: 0 12px 32px rgba(0, 0, 0, .55); font-size: 12.5px; }
.sc-menu button { display: flex; align-items: center; gap: 6px; justify-content: flex-start; }
.sc-menu small { color: var(--muted); }
.sc-tag { position: absolute; top: 3px; left: 3px; padding: 0 5px; border-radius: 4px; font-size: 9.5px; font-weight: 800; font-style: normal; letter-spacing: .03em; }
.sc-tag.pg { background: #e5484d; color: #fff; }
.sc-tag.pv { background: #3fbf6a; color: #0b2a16; }
</style>
