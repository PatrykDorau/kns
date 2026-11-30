<script setup lang="ts">
// Lista wyboru w stylu aplikacji (zamiast systemowego <select>): v-model, opcje [{ value, label, disabled?, group?, keep? }],
// klawiatura (strzałki, Enter, Esc), lista otwiera się w górę, gdy pod polem brakuje miejsca. Dłuższe listy (od 7 opcji
// albo search) mają pole wyszukiwania. group — nagłówek przed opcją; keep — wybór nie zamyka listy (kilka naraz);
// selected — kilka zaznaczonych (zamiast modelValue); display — własny napis na przycisku.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

type Opt = { value: unknown; label: string; disabled?: boolean; group?: string; keep?: boolean }
const props = withDefaults(defineProps<{ modelValue?: unknown; options: Opt[]; placeholder?: string; label?: string; id?: string; disabled?: boolean; compact?: boolean; search?: boolean; selected?: unknown[]; display?: string }>(),
  { modelValue: undefined, placeholder: 'Wybierz…', label: '', id: undefined, disabled: false, compact: false, search: undefined, selected: undefined, display: '' })
const emit = defineEmits<{ 'update:modelValue': [v: unknown]; change: [v: unknown]; pick: [v: unknown] }>()
const open = ref(false)
const up = ref(false)
const active = ref(0)
const q = ref('')
const root = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
const qIn = ref<HTMLInputElement | null>(null)
const isOn = (o: Opt) => (props.selected ? props.selected.includes(o.value) : o.value === props.modelValue)
const current = computed(() => props.options.find(o => o.value === props.modelValue))
const searchable = computed(() => props.search ?? props.options.length >= 7)
const plain = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
const shown = computed(() => { const t = plain(q.value.trim()); return t ? props.options.filter(o => plain(o.label + ' ' + (o.group || '')).includes(t)) : props.options })
watch(q, () => { active.value = Math.max(0, shown.value.findIndex(o => !o.disabled)) })
const scrollAct = () => nextTick(() => list.value?.querySelector('li.act')?.scrollIntoView({ block: 'nearest' }))
// nagłówek grupy przed pierwszą opcją danej grupy (w przefiltrowanej liście)
const head = (i: number) => { const g = shown.value[i].group; return g && (i === 0 || shown.value[i - 1].group !== g) ? g : '' }

function show() {
  if (props.disabled) return
  const r = root.value!.getBoundingClientRect()
  up.value = innerHeight - r.bottom < 300 && r.top > innerHeight - r.bottom
  q.value = ''
  active.value = Math.max(0, props.options.findIndex(isOn))
  open.value = true
  nextTick(() => { scrollAct(); if (searchable.value && matchMedia('(pointer: fine)').matches) qIn.value?.focus() })
  document.addEventListener('pointerdown', outside, true)
}
function hide() { open.value = false; document.removeEventListener('pointerdown', outside, true) }
function outside(e: Event) { if (!root.value?.contains(e.target as Node)) hide() }
function pick(o: Opt) {
  if (!o || o.disabled) return
  emit('pick', o.value)
  if (!o.keep) hide()
  if (!props.selected && o.value !== props.modelValue) { emit('update:modelValue', o.value); emit('change', o.value) }
}
function move(d: number) {
  const n = shown.value.length
  for (let i = 1; i <= n; i++) { const k = (active.value + d * i + n) % n; if (!shown.value[k].disabled) { active.value = k; break } }
  scrollAct()
}
function key(e: KeyboardEvent) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open.value) show(); else move(e.key === 'ArrowDown' ? 1 : -1) }
  else if (e.key === 'Enter' || (e.key === ' ' && e.target !== qIn.value)) { e.preventDefault(); if (open.value) pick(shown.value[active.value]); else show() }
  else if (e.key === 'Escape' && open.value) { e.preventDefault(); e.stopPropagation(); hide() }
  else if (e.key === 'Tab') hide()
  else if (e.key.length === 1 && open.value && !searchable.value) {
    const k = shown.value.findIndex(o => o.label.toLowerCase().startsWith(e.key.toLowerCase()))
    if (k >= 0) { active.value = k; scrollAct() }
  }
}
onBeforeUnmount(hide)
</script>

<template>
  <div ref="root" class="uisel" :class="{ open, compact, disabled }" @keydown="key">
    <button :id="id" type="button" class="uisel-btn" :disabled="disabled" :aria-label="label || undefined" aria-haspopup="listbox" :aria-expanded="open" @click="open ? hide() : show()">
      <span :class="{ ph: !display && !current }">{{ display || (current ? current.label : placeholder) }}</span>
      <svg class="i uisel-chev"><use href="#down"/></svg>
    </button>
    <div v-if="open" class="uisel-pop" :class="{ up }">
      <div v-if="searchable" class="uisel-q"><svg class="i"><use href="#search"/></svg><input ref="qIn" v-model="q" type="search" placeholder="Szukaj…" :aria-label="'Szukaj: ' + (label || 'lista')" autocomplete="off"></div>
      <ul ref="list" class="uisel-list" role="listbox" :aria-label="label || undefined" :aria-multiselectable="selected ? true : undefined">
        <template v-for="(o, i) in shown" :key="String(o.value)">
          <li v-if="head(i)" class="uisel-grp" role="presentation">{{ head(i) }}</li>
          <li role="option" :aria-selected="isOn(o)" :aria-disabled="o.disabled || undefined"
              :class="{ on: isOn(o), act: i === active, dis: o.disabled }" @pointerenter="active = i" @click="pick(o)">
            <span>{{ o.label }}</span><svg v-if="isOn(o)" class="i"><use href="#check"/></svg>
          </li>
        </template>
        <li v-if="!shown.length" class="uisel-none" role="presentation">Nic nie pasuje</li>
      </ul>
    </div>
  </div>
</template>
