<script setup lang="ts">
// Edytor opisów z prostym formatowaniem: pasek (nagłówek, pogrubienie, kursywa, lista, lista numerowana, cytat, link)
// wstawia znaczniki w zaznaczenie, „Podgląd” pokazuje gotowy wygląd. Zapis — zwykły tekst ze znacznikami
// (utils/richText.ts), więc stare opisy i miejsca bez formatowania (kalendarz, newsletter) działają bez zmian.
// Skróty: Ctrl+B, Ctrl+I, Ctrl+K (link).
import { nextTick, ref } from 'vue'
import RichText from '@/components/RichText.vue'

const props = withDefaults(defineProps<{ modelValue?: string; id?: string; placeholder?: string; maxlength?: number; short?: boolean }>(), { modelValue: '', id: undefined, placeholder: '', maxlength: undefined, short: false })
const emit = defineEmits<{ 'update:modelValue': [v: string] }>()
const ta = ref<HTMLTextAreaElement | null>(null)
const preview = ref(false)

function set(v: string, a: number, b: number) {
  emit('update:modelValue', v)
  nextTick(() => { const el = ta.value; if (!el) return; el.focus(); el.setSelectionRange(a, b); grow() })
}
// znacznik wokół zaznaczenia (albo wokół słowa „tekst”, gdy nic nie zaznaczono)
function wrap(mark: string, hint = 'tekst') {
  const el = ta.value; if (!el) return
  const v = props.modelValue || '', a = el.selectionStart, b = el.selectionEnd
  const sel = v.slice(a, b) || hint
  // ile gwiazdek tuż przed i za zaznaczeniem: ** (pogrubienie), * (kursywa), *** (oba)
  const before = v.slice(0, a).match(/\*+$/)?.[0].length || 0, after = v.slice(b).match(/^\*+/)?.[0].length || 0
  const has = (n: number) => (mark === '**' ? n === 2 || n === 3 : n === 1 || n === 3)
  if (has(before) && has(after)) return set(v.slice(0, a - mark.length) + sel + v.slice(b + mark.length), a - mark.length, a - mark.length + sel.length) // drugi raz — zdejmuje
  set(v.slice(0, a) + mark + sel + mark + v.slice(b), a + mark.length, a + mark.length + sel.length)
}
// znacznik na początku zaznaczonych linii (lista, nagłówek, cytat); drugi raz — zdejmuje
function lines(kind: 'h' | 'ul' | 'ol' | 'q') {
  const el = ta.value; if (!el) return
  const v = props.modelValue || ''
  const a = v.lastIndexOf('\n', el.selectionStart - 1) + 1
  let b = v.indexOf('\n', el.selectionEnd); if (b < 0) b = v.length
  const ls = v.slice(a, b).split('\n')
  const re = { h: /^#{2,3}\s+/, ul: /^[-*•]\s+/, ol: /^\d{1,3}[.)]\s+/, q: /^>\s?/ }[kind]
  const off = ls.every(l => !l.trim() || re.test(l))
  const strip = (l: string) => l.replace(/^(#{2,3}\s+|[-*•]\s+|\d{1,3}[.)]\s+|>\s?)/, '')
  let n = 0
  const out = ls.map(l => {
    if (!l.trim() && ls.length > 1) return l
    if (off) return strip(l)
    n++
    return ({ h: '## ', ul: '- ', ol: n + '. ', q: '> ' }[kind]) + strip(l)
  }).join('\n')
  set(v.slice(0, a) + out + v.slice(b), a, a + out.length)
}
function link() {
  const el = ta.value; if (!el) return
  const url = window.prompt('Adres linku (https://…)', 'https://')
  if (!url || !/^(https?:\/\/|mailto:)\S+$/.test(url.trim())) return
  const v = props.modelValue || '', a = el.selectionStart, b = el.selectionEnd
  const text = v.slice(a, b) || 'tekst linku'
  const ins = '[' + text + '](' + url.trim() + ')'
  set(v.slice(0, a) + ins + v.slice(b), a + 1, a + 1 + text.length)
}
// Enter w liście: kolejny punkt (pusty punkt + Enter kończy listę)
function key(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
    const k = e.key.toLowerCase()
    if (k === 'b') { e.preventDefault(); return wrap('**') }
    if (k === 'i') { e.preventDefault(); return wrap('*') }
    if (k === 'k') { e.preventDefault(); return link() }
  }
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
  const el = ta.value!, v = props.modelValue || '', p = el.selectionStart
  if (p !== el.selectionEnd) return
  const start = v.lastIndexOf('\n', p - 1) + 1, line = v.slice(start, p)
  const m = line.match(/^(\s*)([-*•]|\d{1,3}[.)])\s+(.*)$/)
  if (!m) return
  e.preventDefault()
  if (!m[3].trim()) return set(v.slice(0, start) + v.slice(p), start, start) // pusty punkt — koniec listy
  const next = /^\d/.test(m[2]) ? (parseInt(m[2]) + 1) + m[2].slice(-1) : m[2]
  const ins = '\n' + m[1] + next + ' '
  set(v.slice(0, p) + ins + v.slice(p), p + ins.length, p + ins.length)
}
function grow() { const el = ta.value; if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 640) + 'px' }
const input = (e: Event) => { emit('update:modelValue', (e.target as HTMLTextAreaElement).value); grow() }
</script>

<template>
  <div class="rich-ed" :class="{ short }">
    <div class="rich-bar" role="toolbar" aria-label="Formatowanie opisu">
      <template v-if="!preview">
        <button type="button" title="Nagłówek" aria-label="Nagłówek" @click="lines('h')"><b class="rb-h">H</b></button>
        <button type="button" title="Pogrubienie (Ctrl+B)" aria-label="Pogrubienie" @click="wrap('**')"><b>B</b></button>
        <button type="button" title="Kursywa (Ctrl+I)" aria-label="Kursywa" @click="wrap('*')"><i class="rb-i">I</i></button>
        <span class="rb-sep" aria-hidden="true"></span>
        <button type="button" title="Lista" aria-label="Lista punktowana" @click="lines('ul')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3"/><circle cx="4.5" cy="12" r="1.3"/><circle cx="4.5" cy="18" r="1.3"/></svg></button>
        <button type="button" title="Lista numerowana" aria-label="Lista numerowana" @click="lines('ol')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10M4 4.5h1.5V9M3.5 9h3M3.5 14.5c.4-.9 2.9-1.1 2.9.5 0 1.2-2.9 2.1-2.9 3.5h3"/></svg></button>
        <button type="button" title="Wyróżnienie" aria-label="Wyróżniony fragment" @click="lines('q')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14M9 8h10M9 12h10M9 16h6"/></svg></button>
        <button type="button" title="Link (Ctrl+K)" aria-label="Link" @click="link"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg></button>
      </template>
      <span class="rb-spacer"></span>
      <button type="button" class="rb-prev" :class="{ on: preview }" :aria-pressed="preview" :title="preview ? 'Edytuj' : 'Podgląd'" @click="preview = !preview; if (!preview) nextTick(grow)"><svg v-if="!preview" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor"/></svg><span>{{ preview ? 'Edytuj' : 'Podgląd' }}</span></button>
    </div>
    <textarea v-show="!preview" :id="id" ref="ta" :value="modelValue" :placeholder="placeholder" :maxlength="maxlength" @input="input" @keydown="key" @focus="grow"></textarea>
    <div v-if="preview" class="rich-prev">
      <RichText v-if="(modelValue || '').trim()" :text="modelValue" class="ann-view-text" />
      <p v-else class="muted">Pusto — wpisz opis.</p>
    </div>
  </div>
</template>

<style scoped>
.rich-ed { display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 16px; background: var(--input, var(--bg)); overflow: hidden; margin-bottom: 4px; }
.rich-ed:focus-within { border-color: var(--accent); }
.rich-bar { display: flex; align-items: center; gap: 2px; padding: 5px 6px; border-bottom: 1px solid var(--line); background: var(--panel2); overflow-x: auto; scrollbar-width: none; }
.rich-bar button { flex: none; display: grid; place-items: center; min-width: 36px; min-height: 34px; padding: 0 8px; border: 0; border-radius: 9px; background: transparent; color: var(--text); font-size: 15px; box-shadow: none; }
.rich-bar button:hover { background: var(--panel); }
.rich-bar svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.rich-bar svg circle { fill: currentColor; stroke: none; }
.rb-h { font-family: var(--display); font-size: 16px; }
.rb-i { font-family: Georgia, serif; font-weight: 700; }
.rb-sep { width: 1px; height: 20px; margin: 0 4px; background: var(--line); }
.rb-spacer { flex: 1; }
.rich-bar .rb-prev { display: inline-flex; gap: 6px; font-size: 13px; font-weight: 650; padding: 0 12px; }
@media (max-width: 420px) { .rich-bar button { min-width: 32px; padding: 0 6px; } .rb-sep { margin: 0 2px; } .rich-bar .rb-prev:not(.on) span { display: none; } }
.rich-bar .rb-prev.on { background: var(--text); color: var(--bg); }
.rich-ed textarea { display: block; width: 100%; min-height: 130px; margin: 0; border: 0 !important; border-radius: 0; background: transparent; box-shadow: none !important; resize: vertical; line-height: 1.5; }
.rich-ed.short textarea { min-height: 90px; }
.rich-prev { padding: 12px 14px; min-height: 90px; }
.rich-prev .muted { margin: 0; }
</style>
