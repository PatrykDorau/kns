<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { access, api, busy, googleExpired, loginGoogle, role } from '@/stores'
import { studio } from '@/services/studio'

// Logowanie do Google wygasło w trakcie pracy (Google w trybie testowym wylogowuje co 7 dni): okno „Zaloguj ponownie”
// w Rzutniku, Streamie i wszędzie indziej — zamiast samego błędu przy Dysku. W trakcie transmisji tylko karta w rogu,
// żeby niczego nie zasłonić. „Później” — wraca za 30 min (albo przy następnym odrzuceniu po tym czasie).
const snoozeUntil = ref(0), now = ref(Date.now())
const t = setInterval(() => { now.value = Date.now() }, 30000)
onBeforeUnmount(() => clearInterval(t))
const off = api.onGoogleExpired?.(() => { googleExpired.value = true })
onBeforeUnmount(() => off?.())
const show = computed(() => googleExpired.value && !!role.value && access.status === 'active' && !busy.value && now.value >= snoozeUntil.value)
const corner = computed(() => !!studio.live)
const later = () => { snoozeUntil.value = Date.now() + 30 * 60000; now.value = Date.now() }
</script>

<template>
  <div v-if="show" :class="corner ? 'gr-corner' : 'gr-overlay'" @keydown.esc.stop="later">
    <div class="gr-panel" role="alertdialog" :aria-modal="!corner" aria-labelledby="gr-t">
      <b id="gr-t" class="gr-title"><Icon name="info" />Logowanie do Google wygasło</b>
      <p class="gr-text">Zaloguj się ponownie, żeby działały pliki z Dysku. Rzutnik i transmisja działają normalnie. <InfoTip>Google prosi o to co 7 dni. Bez logowania stoją pliki ze wspólnego folderu i przesyłanie do Streamu przez Dysk, a przesyłanie bezpośrednie działa dalej.</InfoTip></p>
      <div class="gr-btns">
        <button @click="later">Później</button>
        <button class="primary" @click="loginGoogle"><Icon name="check" />Zaloguj ponownie</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.gr-overlay { position: fixed; inset: 0; z-index: 990; display: grid; place-items: center; padding: 16px; background: rgba(5, 6, 8, .6); backdrop-filter: blur(3px); }
.gr-corner { position: fixed; right: 16px; bottom: 16px; z-index: 990; width: min(380px, calc(100% - 32px)); }
.gr-panel { width: min(460px, 100%); padding: 18px 20px 16px; border-radius: 18px; border: 1px solid var(--line, #333); background: var(--panel, #1c1d21); box-shadow: 0 24px 60px -20px rgba(0, 0, 0, .8); }
.gr-corner .gr-panel { border-color: #e3a008; }
.gr-title { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 16px; }
.gr-text { margin: 0 0 14px; line-height: 1.5; font-size: 13.5px; color: var(--muted); }
.gr-btns { display: flex; justify-content: flex-end; gap: 8px; }
</style>
