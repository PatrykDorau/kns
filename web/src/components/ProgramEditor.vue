<script lang="ts">
// @ts-nocheck — przeniesione z index.html
import { computed, defineComponent, ref } from 'vue'
import { CATEGORIES, PRAYER_TYPES, addMinutes, category, categoryName, offsetOf, setCategory } from '@/services/church'
import { uid } from '@/services/drive'
export default defineComponent({
  props: { items: { type: Array, required: true }, start: { type: String, default: '00:00' }, readonly: Boolean, sermon: Object, template: Array },
  emits: ['fill'],
  setup(props) {
    const timeOf = p => addMinutes(props.start || '00:00', p.offset)
    const sorted = computed(() => [...props.items].sort((a, b) => a.offset - b.offset))
    // Czas trwania punktu: do następnego punktu programu.
    const openKey = ref('') // rozwinięty punkt (edycja godziny, rodzaju, opisu, osoby)
    // usuwanie dwuetapowe: pierwsze kliknięcie uzbraja przycisk na 4 sekundy, drugie usuwa
    const delArmed = ref(null)
    let delTimer = 0
    function askDelete(p) {
      clearTimeout(delTimer)
      if (delArmed.value !== p) { delArmed.value = p; delTimer = setTimeout(() => { delArmed.value = null }, 4000); return }
      delArmed.value = null
      const i = props.items.indexOf(p)
      if (i >= 0) props.items.splice(i, 1)
    }
    const initialsOf = name => String(name).split(/[\s,]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
    const duration = p => { const i = sorted.value.indexOf(p), next = sorted.value[i + 1]; return next ? next.offset - p.offset : 0 }
    function setTime(p, t) {
      if (!t) return
      p.offset = offsetOf(props.start || '00:00', t)
      props.items.sort((a, b) => a.offset - b.offset)
    }
    function add() {
      const last = props.items[props.items.length - 1]
      const p = { key: uid(), offset: last ? last.offset + 10 : 0, category: 'inne', title: '', person: '', note: '' }
      props.items.push(p); openKey.value = p.key
    }
    const cat = p => category(p.category)
    const label = p => {
      if (p.category === 'kazanie' && props.sermon) {
        const title = [p.title || props.sermon.title, props.sermon.passage].filter(Boolean).join(', ')
        return [title, p.person || props.sermon.speaker].filter(Boolean).join(' — ')
      }
      if (p.category === 'modlitwa' && p.prayer) return [p.prayer + (p.title ? ': ' + p.title : ''), p.person].filter(Boolean).join(' — ')
      return [p.title, p.person].filter(Boolean).join(' — ')
    }
    // rodzaj modlitwy: drugie stuknięcie w ten sam — bez rodzaju
    const setPrayer = (p, v) => { if (!v || p.prayer === v) delete p.prayer; else p.prayer = v }
    // „Inne” bez własnej nazwy nic nie mówi: główny jest wtedy opis, a osoba idzie pod spód
    const plainOther = p => p.category === 'inne' && !p.categoryName && !!p.title
    const headline = p => (plainOther(p) ? p.title : categoryName(p))
    const subline = p => (plainOther(p) ? p.person : label(p))
    return { prayerTypes: PRAYER_TYPES, setPrayer, delArmed, askDelete, plainOther, headline, subline, catName: categoryName, setCategory, openKey, initialsOf, duration, categories: CATEGORIES, timeOf, sorted, setTime, add, cat, label }
  },
})
</script>

<template>
  <div class="program">
    <ol v-if="readonly" class="timeline">
      <li v-if="!items.length" class="note">Program nie jest jeszcze ułożony.</li>
      <li v-for="p in sorted" :key="p.key">
        <time>{{ timeOf(p) }}</time>
        <span class="tl-ic"><svg class="i"><use :href="'#' + cat(p).icon"/></svg></span>
        <span class="tl-body"><b>{{ headline(p) }}</b><span v-if="subline(p)">{{ subline(p) }}</span><slot name="item" :item="p"></slot></span>
        <small v-if="duration(p)" class="tl-dur">{{ duration(p) }} min</small>
      </li>
    </ol>
    <template v-else>
      <div v-for="(p, i) in items" :key="p.key" class="pg-row" :class="{ open: openKey === p.key }">
        <button type="button" class="pg-head" :aria-expanded="openKey === p.key" @click="openKey = openKey === p.key ? '' : p.key">
          <time>{{ timeOf(p) }}</time>
          <span class="tl-ic"><svg class="i"><use :href="'#' + cat(p).icon"/></svg></span>
          <span class="pg-main"><small v-if="label(p) && !plainOther(p)">{{ catName(p) }}</small><b>{{ label(p) || catName(p) }}</b></span>
          <span class="pg-side"><small v-if="duration(p)">{{ duration(p) }} min</small><span v-if="p.person" class="pg-person" :title="p.person">{{ initialsOf(p.person) }}</span><small v-else class="pg-noone">Brak osób</small></span>
          <svg class="i pg-chev"><use href="#down"/></svg>
        </button>
        <div v-if="openKey === p.key" class="pg-edit">
        <div class="pg-top">
          <label>Godzina<input type="time" :value="timeOf(p)" @change="setTime(p, $event.target.value)"></label>
          <label>Rodzaj<input class="pg-cat" :value="catName(p)" list="pg-cats" placeholder="Wybierz albo wpisz" autocomplete="off" @change="setCategory(p, $event.target.value)" @focus="$event.target.select()"></label>
        </div>
        <div v-if="p.category === 'modlitwa'" class="pg-prayer">
          <label :for="'pr-' + p.key">Rodzaj modlitwy</label>
          <div class="pg-chips" role="group" aria-label="Rodzaj modlitwy">
            <button v-for="t in prayerTypes" :key="t" type="button" class="pg-chip" :aria-pressed="p.prayer === t" @click="setPrayer(p, t)">{{ t }}</button>
          </div>
          <input :id="'pr-' + p.key" :value="prayerTypes.includes(p.prayer) ? '' : p.prayer || ''" placeholder="albo wpisz własny, np. Za Ukrainę" autocomplete="off" @change="setPrayer(p, $event.target.value.trim())">
        </div>
        <div class="pg-fields">
          <label>Opis<input v-model="p.title" :placeholder="p.category === 'kazanie' ? 'Tytuł (gdy inny niż w sekcji Kazanie)' : 'np. Pieśń / kolekta'" autocomplete="off"></label>
          <label>Kto prowadzi<input v-model="p.person" autocomplete="off"></label>
        </div>
        <button class="pg-del" :class="{ armed: delArmed === p }" type="button" @click="askDelete(p)"><svg class="i"><use href="#trash"/></svg>{{ delArmed === p ? 'Na pewno usunąć? Kliknij ponownie' : 'Usuń punkt' }}</button>
        </div>
        <slot name="item" :item="p"></slot>
      </div>
      <datalist id="pg-cats"><option v-for="c in categories" :key="c.id" :value="c.name"></option></datalist>
      <div class="pg-add">
        <button type="button" @click="add"><svg class="i"><use href="#plus"/></svg>Dodaj punkt</button>
        <button v-if="template && template.length" type="button" @click="$emit('fill')">Z szablonu</button>
      </div>
    </template>
  </div>
</template>
