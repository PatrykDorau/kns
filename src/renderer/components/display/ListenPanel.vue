<script setup lang="ts">
// Rzutnik → „Pieśń po śpiewie”: włącznik nasłuchu, wejście dźwięku, model, samodzielne włączanie i wejście do ekranu próby.
// Logika: stores/songListen.ts.
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import ListenSetup from '@/components/display/ListenSetup.vue'
import { settings } from '@/stores'
import { listen, listenInput, listenModel, listenReady, startListen, stopListen } from '@/stores/songListen'

const emit = defineEmits<{ close: [] }>()
const width = () => Math.max(0, Math.min(100, (listen.db + 60) / 60 * 100)) + '%'
</script>

<template>
  <div class="np" role="dialog" aria-label="Pieśń po śpiewie">
    <div class="np-head"><b>Pieśń po śpiewie</b><button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button></div>

    <section>
      <label class="ln-row">
        <span><b>Słuchaj zespołu</b><small>Rozpoznaje śpiewane słowa i podpowiada pieśń. Dźwięk zostaje na tym komputerze i nie jest zapisywany.</small></span>
        <input class="sw" type="checkbox" :checked="listen.on" :disabled="!listen.on && (!listenReady || !listenInput)" aria-label="Słuchaj zespołu" @change="listen.on ? stopListen() : startListen()">
      </label>
      <ListenSetup class="ln-set" />

      <p v-if="listen.error" class="ln-bad" role="alert">{{ listen.error }}</p>
      <template v-if="listen.on">
        <div class="ln-level" aria-hidden="true"><i :style="{ width: width() }"></i></div>
        <p class="np-muted">
          <template v-if="listen.state === 'starting'">Wczytuję model…</template>
          <template v-else-if="listen.slow">Komputer nie nadąża z rozpoznawaniem — {{ listenModel === 'turbo' ? 'wybierz model „Szybki”' : 'podpowiedzi będą spóźnione' }}.</template>
          <template v-else-if="listen.text">Słyszę: „{{ listen.text.slice(-140) }}”</template>
          <template v-else>{{ listen.sound ? 'Słyszę dźwięk, czekam na wyraźne słowa.' : 'Cisza. Czekam na śpiew.' }}</template>
        </p>
      </template>
    </section>

    <section>
      <label class="ln-row">
        <span><b>Włączaj pieśni sama <InfoTip>Dotyczy tylko pieśni z listy na nabożeństwo, gdy rzutnik wyświetla. Nie rusza ukrytego ani zamrożonego obrazu, filmu i strony, a po każdej ręcznej zmianie czeka 20 sekund. Zwrotki przełączasz ręcznie.</InfoTip></b><small>Rozpoznana pieśń z listy wchodzi na rzutnik bez klikania. Wyłączone: tylko podpowiedź z przyciskiem „Pokaż”.</small></span>
        <input v-model="settings.listenAuto" class="sw" type="checkbox" aria-label="Włączaj pieśni sama">
      </label>
    </section>

    <section>
      <div class="ln-row">
        <span><b>Próba zespołu</b><small>Zapisuje kolejność pieśni i zwrotek, żeby ustawić ją na nabożeństwo.</small></span>
        <button class="small primary" @click="listen.rehearsalOpen = true; emit('close')"><Icon name="checklist" />{{ listen.rehearsing ? 'Pokaż próbę' : 'Otwórz' }}</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.np { position: absolute; z-index: 60; top: calc(100% + 6px); right: 0; width: min(460px, calc(100vw - 24px)); max-height: min(680px, 82vh); overflow: auto; padding: 12px 14px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line); box-shadow: 0 16px 40px rgba(0, 0, 0, .4); display: grid; gap: 12px; text-align: left; }
.np-head { display: flex; align-items: center; justify-content: space-between; }
.np section + section { padding-top: 10px; border-top: 1px solid var(--line); }
.np-muted { margin: 4px 0 0; font-size: 12.5px; color: var(--muted); }
.ln-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
label.ln-row { cursor: pointer; }
.ln-row > button { flex: none; }
.ln-row span { display: grid; gap: 2px; font-size: 14px; }
.ln-row small { color: var(--muted); font-size: 12.5px; line-height: 1.4; }
.ln-set { margin-top: 14px; }
.ln-bad { margin: 8px 0 0; font-size: 13px; color: #ff6b70; }
.ln-level { height: 5px; margin-top: 10px; border-radius: 3px; overflow: hidden; background: var(--panel3); }
.ln-level i { display: block; height: 100%; background: #3ccf73; transition: width .2s linear; }
</style>
