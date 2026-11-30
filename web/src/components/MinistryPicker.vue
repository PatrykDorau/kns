<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted } from 'vue'
import { useApp } from '@/composables/useApp'
import UiSelect from '@/components/UiSelect.vue'

// „Kto widzi” w jednej liście (z wyszukiwaniem): wszyscy z gośćmi, członkowie, rada zboru (gdy dostępna) i służby
// (kilka naraz — widzą tylko osoby z tych służb, ich liderzy i osoby z prawem edycji; pilnuje baza).
// v-model:audience ('public' | 'members' | 'council'), v-model (służby).
export default defineComponent({
  components: { UiSelect },
  props: { modelValue: { type: Array, default: () => [] }, audience: { type: String, default: 'members' }, council: { type: Boolean, default: false }, guests: { type: Boolean, default: true }, id: { type: String, default: undefined } },
  emits: ['update:modelValue', 'update:audience'],
  setup(props, { emit }) {
    const app = useApp()
    onMounted(() => { if (!app.serve.list.length) app.loadServe() })
    const picked = computed(() => props.modelValue || [])
    const BASE = { public: 'Wszyscy — także goście bez konta', members: props.guests ? 'Członkowie (zatwierdzeni)' : 'Wszyscy członkowie', council: 'Tylko rada zboru' }
    const options = computed(() => [
      ...(props.guests ? [{ value: 'public', label: BASE.public }] : []),
      { value: 'members', label: BASE.members },
      ...(props.council || props.audience === 'council' ? [{ value: 'council', label: BASE.council }] : []),
      ...app.serve.list.map(m => ({ value: 'm:' + m.id, label: m.name, group: 'Tylko dla służb (można kilka)', keep: true })),
    ])
    const selected = computed(() => (picked.value.length ? picked.value.map(id => 'm:' + id) : [props.audience]))
    const names = computed(() => picked.value.map(id => app.serve.list.find(m => m.id === id)?.name).filter(Boolean))
    const display = computed(() => (picked.value.length ? (picked.value.length === 1 ? 'Służba: ' : 'Służby: ') + (names.value.join(', ') || '…') : BASE[props.audience] || BASE.members))
    function pick(v) {
      if (String(v).startsWith('m:')) {
        const id = v.slice(2), next = picked.value.includes(id) ? picked.value.filter(x => x !== id) : [...picked.value, id]
        emit('update:modelValue', next)
        if (next.length && props.audience !== 'members') emit('update:audience', 'members')
      } else { if (picked.value.length) emit('update:modelValue', []); emit('update:audience', v) }
    }
    return { options, selected, display, pick, picked }
  },
})
</script>

<template>
  <div class="mpick">
    <UiSelect :id="id" label="Kto widzi" :options="options" :selected="selected" :display="display" search @pick="pick" />
    <p v-if="picked.length" class="note">Widzą tylko osoby z {{ picked.length === 1 ? 'tej służby' : 'tych służb' }}, ich liderzy i osoby z prawem edycji. Nie trafi do gości ani do newslettera.</p>
  </div>
</template>

<style scoped>
.mpick { margin: 0 0 4px; }
.mpick .note { margin: 6px 0 0; }
</style>
