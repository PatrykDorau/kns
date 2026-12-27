<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api } from '@/stores'
import { studio } from '@/services/studio'

// Logowanie trwa w przeglądarce (Google albo YouTube). Aplikacja nie wie, czy ktoś zamknął tamtą kartę, więc cały czas można
// otworzyć ją jeszcze raz, skopiować adres do innej przeglądarki albo zrezygnować. W trakcie transmisji — karta w rogu.
const state = ref<{ on: boolean, kind?: string, denied?: boolean }>({ on: false }), again = ref(false), copied = ref(false)
const off = api.onLoginState?.(s => { if (!state.value.on) again.value = copied.value = false; state.value = s })
onBeforeUnmount(() => off?.())
const corner = computed(() => !!studio.live)
async function open() { state.value = { ...state.value, denied: false }; again.value = !!await api.loginAgain() }
async function copy() { copied.value = !!await api.loginCopy() }
const cancel = () => api.loginCancel()
</script>

<template>
  <div v-if="state.on" :class="corner ? 'lw-corner' : 'lw-overlay'" @keydown.esc.stop="cancel">
    <div class="lw" role="dialog" :aria-modal="!corner" aria-labelledby="lw-t">
      <b id="lw-t" class="lw-t">{{ state.denied ? 'Nie zalogowano' : 'Dokończ logowanie w przeglądarce' }}</b>
      <p v-if="state.denied" class="lw-p" role="status">Zabrakło zgody na dostęp do konta. Otwórz stronę jeszcze raz albo anuluj.</p>
      <p v-else class="lw-p" role="status">{{ again ? 'Strona otworzyła się jeszcze raz.' : state.kind === 'yt' ? 'Wybierz konto kanału YouTube i zatwierdź zgodę.' : 'Wybierz swoje konto Google i zatwierdź zgodę.' }} Potem aplikacja wróci sama.</p>
      <div class="lw-again"><span>Strona się nie otworzyła albo karta jest zamknięta?</span>
        <button class="primary" autofocus @click="open"><Icon name="refresh" />Otwórz stronę ponownie</button></div>
      <div class="lw-foot"><button class="small" title="Do wklejenia w innej przeglądarce na tym komputerze" @click="copy"><Icon :name="copied ? 'check' : 'copy'" />{{ copied ? 'Skopiowano' : 'Kopiuj adres' }}</button><span class="spacer"></span><button class="small" @click="cancel">Anuluj logowanie</button></div>
    </div>
  </div>
</template>

<style scoped>
.lw-overlay { position: fixed; inset: 0; z-index: 995; display: grid; place-items: center; padding: 16px; background: rgba(5, 6, 8, .6); }
.lw-corner { position: fixed; right: 16px; bottom: 16px; z-index: 995; width: min(380px, calc(100% - 32px)); }
.lw { width: min(440px, 100%); padding: 22px 22px 16px; border: 1px solid var(--line); border-radius: 18px; background: var(--panel); box-shadow: 0 24px 60px -20px rgba(0, 0, 0, .8); }
.lw-t { font-size: 17px; }
.lw-p { margin: 6px 0 16px; color: var(--muted); font-size: 14px; line-height: 1.5; }
.lw-again { display: grid; gap: 10px; padding: 14px; border-radius: 12px; background: var(--panel2); font-size: 13.5px; }
.lw-again button { justify-content: center; }
.lw button { display: inline-flex; align-items: center; gap: 7px; }
.lw-foot { display: flex; align-items: center; gap: 8px; margin-top: 14px; }
</style>
