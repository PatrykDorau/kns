<script lang="ts">
// @ts-nocheck — szablon przeniesiony z App.vue; stan i działania wspólne (useApp)
import { computed, defineComponent } from 'vue'
import { useApp } from '@/composables/useApp'

// Dolny pasek: główne części aplikacji (chowa się przy edycji, żeby nie zasłaniał „Zapisz”).
// Podświetlona jest ta część, w której dany widok leży w menu — także po wejściu z linku albo powiadomienia.
export default defineComponent({
  setup() {
    const app = useApp()
    const on = computed(() => {
      const v = r => r?.value
      if (v(app.serveView)) return 'serve'
      if (v(app.calView) || v(app.gcalView) || (v(app.currentEvent) && !v(app.fromMore))) return 'cal'
      const more = [app.moreView, app.fromMore, app.songView, app.song, app.peopleView, app.profileView, app.goalsView, app.votesView, app.prayView, app.asbView, app.listenView, app.svcListView, app.annView, app.protoView, app.currentProto, app.tplView, app.tplType, app.bugsView, app.page]
      return more.some(v) ? 'more' : 'start'
    })
    return { ...app, tabOn: on }
  },
})
</script>

<template>
<nav class="tabbar" aria-label="Części aplikacji">
  <button :class="{ on: tabOn === 'start' }" :aria-current="tabOn === 'start' ? 'page' : null" @click="showServices"><svg class="i"><use href="#church"/></svg>Start</button>
  <button v-if="modOn('cal')" :class="{ on: tabOn === 'cal' }" :aria-current="tabOn === 'cal' ? 'page' : null" @click="openCalendar"><svg class="i"><use href="#calendar"/></svg>Kalendarz</button>
  <button v-if="modOn('serve')" :class="{ on: tabOn === 'serve' }" :aria-current="tabOn === 'serve' ? 'page' : null" @click="openServe"><svg class="i"><use href="#serve"/></svg>Zaangażuj się</button>
  <button :class="{ on: tabOn === 'more' }" :aria-current="tabOn === 'more' ? 'page' : null" @click="openMore"><svg class="i"><use href="#menu"/></svg>Więcej<span v-if="canManage && pendingCount" class="count">{{ pendingCount }}</span></button>
</nav>
</template>
