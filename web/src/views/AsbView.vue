<script lang="ts">
// @ts-nocheck — szablon przeniesiony z App.vue; stan i działania wspólne (useApp)
import { computed, defineComponent, ref, watch } from 'vue'
import { useApp } from '@/composables/useApp'
import EmptyState from '@/components/EmptyState.vue'
import AsbStats from '@/components/AsbStats.vue'

// AsbView
// Grafik: na górze najbliższe spotkanie, pod nim nadchodzące; minione zwinięte w jeden wiersz („Minione spotkania”).
export default defineComponent({
  components: { EmptyState, AsbStats },
  setup() {
    const app = useApp(), { asb, asbGroups, asbList, asbNext, todayStr, asbPause } = app
    const hero = computed(() => (asb.kind ? null : asbNext.value)) // przy filtrze zostaje sama lista
    const isPast = (g, m) => (m.date ? m.date < todayStr.value : g.past)
    const part = want => asbGroups.value.map(g => ({ ...g, list: g.list.filter(m => isPast(g, m) === want && m.id !== hero.value?.id) })).filter(g => g.list.length)
    const past = computed(() => part(true)), next = computed(() => part(false))
    const pastCount = computed(() => past.value.reduce((n, g) => n + g.list.length, 0))
    const pastOpen = ref(false)
    watch(() => asb.season, () => { pastOpen.value = false })
    const showPast = computed(() => pastOpen.value || (!next.value.length && !hero.value)) // dawny rok — od razu cały
    const shown = computed(() => {
      let concept = null // nagłówek cyklu tam, gdzie się zaczyna na tym, co widać
      return [...(showPast.value ? past.value.map(g => ({ ...g, was: true })) : []), ...next.value].map(g => ({ ...g, list: g.list.map(m => {
        const cyc = m.kind === 'cykliczne', head = cyc && !!m.concept && m.concept !== concept
        if (cyc) concept = m.concept
        return { ...m, conceptStart: head }
      }) }))
    })
    // rodzaje, które w tym roku naprawdę są; jeden rodzaj — nie ma czego filtrować
    const kinds = computed(() => app.ASB_KINDS.map(k => ({ ...k, n: asbList.value.filter(m => m.kind === k.id && !asbPause(m)).length })).filter(k => k.n))
    return { ...app, hero, pastCount, pastOpen, showPast, shown, kinds }
  },
})
</script>

<template>
  <div class="seg asb-tabs" role="tablist" aria-label="ASB">
    <button role="tab" :aria-selected="asb.tab === 'plan'" :class="{ on: asb.tab === 'plan' }" @click="asb.tab = 'plan'">Grafik</button>
    <button role="tab" :aria-selected="asb.tab === 'ideas'" :class="{ on: asb.tab === 'ideas' }" @click="asb.tab = 'ideas'">Pomysły<template v-if="asb.ideas.length"> ({{ asb.ideas.length }})</template></button>
    <button v-if="canAsb" role="tab" :aria-selected="asb.tab === 'stats'" :class="{ on: asb.tab === 'stats' }" @click="asb.tab = 'stats'">Statystyki</button>
  </div>
  <AsbStats v-if="asb.tab === 'stats' && canAsb" />
  <div v-else-if="asb.busy && !asb.meetings.length" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 6" :key="n" class="skel skel-row"></div></div>
  <p v-else-if="asb.error" class="error">{{ asb.error }}</p>
  <template v-else-if="asb.tab === 'ideas'">
    <div class="asb-idea-add">
      <input v-model="asb.ideaTopic" placeholder="Nowy pomysł — temat" aria-label="Temat pomysłu" autocomplete="off" @keydown.enter="asbIdeaAdd">
      <input v-model="asb.ideaAuthor" placeholder="Pomysłodawca" aria-label="Pomysłodawca" autocomplete="off" @keydown.enter="asbIdeaAdd">
      <button :disabled="busy || !asb.ideaTopic.trim()" @click="asbIdeaAdd"><svg class="i"><use href="#plus"/></svg>Dodaj</button>
    </div>
    <p v-if="!asb.ideas.length" class="note">Na razie nie ma pomysłów — dopisz pierwszy.</p>
    <p v-if="asb.ideas.length" class="note asb-vote-note">Głosuj na pomysły, które chcesz zobaczyć na spotkaniu — najpopularniejsze są na górze.</p>
    <div v-for="i in asbIdeasSorted" :key="i.id" class="mn-person asb-idea">
      <button class="asb-vote" :class="{ on: i.voted }" :aria-pressed="i.voted" :aria-label="(i.voted ? 'Cofnij głos: ' : 'Zagłosuj: ') + i.topic + ' (' + (i.votes || 0) + ')'" :title="i.voted ? 'Cofnij głos' : 'Zagłosuj'" @click="asbIdeaVote(i)"><svg class="i"><use href="#up"/></svg><b>{{ i.votes || 0 }}</b></button>
      <span><b>{{ i.topic }}</b><small v-if="i.author">{{ i.author }}</small></span>
      <button v-if="canAsb" :disabled="busy" title="Nowe spotkanie z tym tematem" @click="asbEdit(null, i)"><svg class="i"><use href="#calendar"/></svg><span>Zaplanuj</span></button>
      <button v-if="canAsb" class="icon" :disabled="busy" aria-label="Usuń pomysł" title="Usuń pomysł" @click="asbIdeaDelete(i)"><svg class="i"><use href="#x"/></svg></button>
    </div>
  </template>
  <template v-else>
    <button v-if="hero" class="mo-next asb-hero" @click="asbPreview = hero">
      <span class="mo-next-d"><small>{{ wd(hero.date) }}</small><b>{{ day(hero.date) }}</b><small>{{ month(hero.date) }}</small></span>
      <span class="mo-next-b"><small>Najbliższe{{ hero.kind !== 'cykliczne' ? ' · ' + asbKindName(hero.kind) : '' }}</small><b>{{ asbTitle(hero) }}</b><span v-if="hero.time || hero.place">{{ [hero.time, hero.place].filter(Boolean).join(' · ') }}</span><span v-if="hero.leader">Prowadzi: {{ hero.leader }}<template v-if="hero.helper && hero.helper !== hero.leader"> · pomaga: {{ hero.helper }}</template></span><span v-if="canAsb && asbMissing(hero).length" class="asb-hero-miss">Brakuje: {{ asbMissing(hero).join(', ') }}</span></span>
      <svg class="i"><use href="#chev"/></svg>
    </button>
    <div v-if="hero && (hero.files || []).length" class="asb-file-row">
      <button v-for="f in hero.files" :key="f.path || f.url" type="button" class="chipbtn" :title="'Otwórz ' + f.name" @click="asbOpenFile(f)"><svg class="i"><use href="#clip"/></svg>{{ f.name }}</button>
    </div>
    <p v-if="!canAsb" class="note asb-ro">Widzisz grafik jako zaangażowany — zmiany wprowadzają organizatorzy ASB. Swoje pomysły dopisz w zakładce „Pomysły”.</p>
    <div v-if="canAsb && asbList.length" class="asb-tools">
      <button class="primary asb-add" @click="asbEdit()"><svg class="i"><use href="#plus"/></svg><span>Dodaj<span class="asb-add-l"> spotkanie</span></span></button>
      <button v-if="msgRanks.some(r => r.id === 'asb')" title="Powiadomienie dla wszystkich z rangą ASB" @click="openMsg({ ranks: ['asb'] })"><svg class="i"><use href="#megaphone"/></svg>Wiadomość</button>
    </div>
    <div v-if="asbSeasons.length > 1" class="asb-seasons" role="tablist" aria-label="Rok akademicki">
      <button v-for="se in asbSeasons" :key="se" class="chipbtn" :class="{ on: asb.season === se }" @click="asb.season = se">{{ se }}</button>
    </div>
    <div v-if="kinds.length > 1 || asb.kind || (canAsb && asbMissingCount)" class="asb-kinds" role="group" aria-label="Rodzaj spotkań">
      <button class="chipbtn" :class="{ on: !asb.kind }" @click="asb.kind = ''">Wszystkie</button>
      <template v-if="kinds.length > 1"><button v-for="k in kinds" :key="k.id" class="chipbtn" :class="['k-' + k.id, { on: asb.kind === k.id }]" @click="asb.kind = asb.kind === k.id ? '' : k.id"><i></i>{{ k.plural }} · {{ k.n }}</button></template>
      <button v-if="canAsb && asbMissingCount" class="chipbtn miss" :class="{ on: asb.kind === 'braki' }" title="Najbliższe spotkania bez tematu, prowadzącego albo miejsca" @click="asb.kind = asb.kind === 'braki' ? '' : 'braki'"><svg class="i"><use href="#warn"/></svg>Do uzupełnienia · {{ asbMissingCount }}</button>
    </div>
    <EmptyState v-if="!asbList.length" icon="book" title="Grafik na ten rok jest pusty" :text="canAsb ? 'Dodaj pierwsze spotkanie — temat i prowadzącego możesz dopisać później.' : 'Gdy organizatorzy zaplanują spotkania, zobaczysz je tutaj.'"><button v-if="canAsb" class="primary" @click="asbEdit()"><svg class="i"><use href="#plus"/></svg>Dodaj spotkanie</button></EmptyState>
    <p v-else-if="!asbGroups.length" class="note">W tym roku nie ma jeszcze takich spotkań.</p>
    <button v-if="pastCount && (shown.some(g => !g.was) || hero)" class="asb-past" :aria-expanded="showPast" @click="pastOpen = !pastOpen">
      <span class="asb-past-m">Minione spotkania</span>
      <small>{{ pastCount }}<template v-if="asbAvg"> · średnio {{ asbAvg }} os.</template></small>
      <svg class="i"><use href="#down"/></svg>
    </button>
    <template v-for="g in shown" :key="(g.was ? 'p' : 'n') + g.month">
      <h2 class="mn-sec">{{ g.month }}{{ g.was && shown.some(x => !x.was && x.month === g.month) ? ' · minione' : '' }}</h2>
      <template v-for="m in g.list" :key="m.id">
        <p v-if="m.conceptStart" class="asb-concept">{{ m.concept }}</p>
        <button class="asb-row" :class="['k-' + m.kind, { past: m.date && m.date < todayStr, next: asbNext && m.id === asbNext.id, pause: asbPause(m), incomplete: asbMissing(m).length }]" @click="asbPreview = m">
          <span class="asb-date"><small>{{ m.date ? wd(m.date) : '' }}</small><b>{{ m.date ? day(m.date) : '—' }}</b><small>{{ m.date ? month(m.date) : '' }}</small></span>
          <span class="asb-body">
            <span v-if="m.kind !== 'cykliczne'" class="asb-badge">{{ asbKindName(m.kind) }}</span>
            <b>{{ asbTitle(m) }}</b>
            <small v-if="canAsb && asbMissing(m).length" class="asb-miss"><svg class="i"><use href="#warn"/></svg>Brakuje: {{ asbMissing(m).join(', ') }}</small>
            <small v-if="m.leader && !asbPause(m)">Prowadzi: {{ m.leader }}<template v-if="m.helper && m.helper !== m.leader"> · pomaga: {{ m.helper }}</template></small>
            <small v-if="(m.kind !== 'cykliczne' && m.time) || m.place">{{ [m.kind !== 'cykliczne' ? m.time : '', m.place].filter(Boolean).join(' · ') }}</small>
            <small v-if="m.int_idea || m.int_date || m.int_organizer" class="asb-int">Integracja: {{ [m.int_idea, m.int_date, m.int_organizer].filter(Boolean).join(' · ') }}</small>
            <small v-if="m.note || m.study || (m.files || []).length" class="asb-meta">
              <span v-if="m.note"><svg class="i"><use href="#pencil"/></svg>Notatka</span>
              <span v-if="m.study || (m.files || []).length"><svg class="i"><use href="#file"/></svg>Rozważanie<template v-if="(m.files || []).length"> · {{ m.files.length }} {{ m.files.length === 1 ? 'plik' : m.files.length < 5 ? 'pliki' : 'plików' }}</template></span>
            </small>
          </span>
          <span v-if="m.attendance != null" class="asb-att" title="Frekwencja">{{ m.attendance }}</span>
        </button>
        <div v-if="(m.files || []).length" class="asb-file-row">
          <button v-for="f in m.files" :key="f.path || f.url" type="button" class="chipbtn" :title="'Otwórz ' + f.name" @click="asbOpenFile(f)"><svg class="i"><use href="#clip"/></svg>{{ f.name }}</button>
        </div>
      </template>
    </template>
  </template>
</template>
