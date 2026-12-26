<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Po zamknięciu aplikacji w trakcie transmisji: YouTube dalej czeka na obraz — jeden przycisk i widzowie wracają na tę samą.
const { resume, resumeBc, resuming, resumeLive, dropResume, liveOn, liveError, yt } = useDesk()
</script>

<template>
  <div v-if="resume && !liveOn" class="rsm" role="alert">
    <Icon name="camera" />
    <span class="rsm-t"><b>Transmisja czeka na wznowienie</b><small>{{ liveError || (resumeBc ? '„' + resumeBc.title + '” jest nadal otwarta na YouTube.' : yt.loggedIn ? 'Sprawdzam, czy YouTube ją jeszcze trzyma…' : 'Połącz konto YouTube, żeby ją wznowić.') }}</small></span>
    <button class="rsm-go" :disabled="!resumeBc || resuming" @click="resumeLive">{{ resuming ? 'Wznawiam…' : 'Wznów transmisję' }}</button>
    <button class="small" :disabled="resuming" :title="resumeBc ? 'Kończy transmisję na YouTube' : 'Nie pytaj więcej o tę transmisję'" @click="dropResume">{{ resumeBc ? 'Zakończ ją' : 'Pomiń' }}</button>
  </div>
</template>

<style scoped>
.rsm { display: flex; align-items: center; gap: 12px; margin: 8px 8px 4px; padding: 10px 14px; border: 1px solid #e5484d; border-radius: 14px; background: color-mix(in srgb, #e5484d 14%, var(--panel)); }
.rsm > :deep(svg) { flex: none; width: 22px; height: 22px; color: #ff8a8d; }
.rsm-t { flex: 1; min-width: 0; display: grid; line-height: 1.35; }
.rsm-t small { color: var(--muted); font-size: 13px; }
.rsm-go { height: 38px; padding: 0 18px; border: 0; border-radius: 999px; background: #e5484d; color: #fff; font-weight: 800; }
.rsm-go:disabled { opacity: .5; }
</style>
