<script setup lang="ts">
import { computed, ref } from 'vue'
import qrcode from 'qrcode-generator'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { settings } from '@/stores'
import { alarm, alarmTopic, newAlarmTopic, sendAlarm } from '@/services/alarm'

// Alarm na telefon: jedna osoba realizuje wszystko i nie patrzy ciągle na pasek stanu. Tu tylko włączenie i kod;
// transmisji pilnuje StreamDesk (działa także przy schowanej kolumnie).
const url = computed(() => 'https://ntfy.sh/' + alarmTopic())
const qr = computed(() => { const q = qrcode(0, 'M'); q.addData(url.value); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) })
const state = ref('')
async function test() { state.value = '…'; state.value = await sendAlarm('Próbny alarm', 'Tak przyjdzie wiadomość, gdy transmisja będzie miała problem.') ? 'Wysłany. Telefon powinien zadzwonić.' : alarm.error }
</script>

<template>
  <section class="desk-ctrl da">
    <label class="da-on"><span><b>Alarm na telefon</b> <InfoTip>Telefon zadzwoni, gdy przez kilka sekund nie ma dźwięku, obrazu z kamery albo nic nie wychodzi do YouTube. Działa przy zablokowanym ekranie. Gdy padnie internet w komputerze, wiadomość przyjdzie dopiero po jego powrocie.</InfoTip></span>
      <input v-model="settings.alarm" class="sw" type="checkbox" role="switch" aria-label="Alarm na telefon"></label>
    <template v-if="settings.alarm">
      <ol class="da-steps"><li>Zainstaluj na telefonie aplikację <b>ntfy</b>.</li><li>Zeskanuj kod i wybierz „Subskrybuj”.</li></ol>
      <div class="da-qr" v-html="qr"></div>
      <div class="da-row"><button class="small" @click="test"><Icon name="bell" />Próbny alarm</button><button class="small" title="Stary kod przestanie działać" @click="newAlarmTopic()">Nowy kod</button></div>
      <p v-if="state" class="da-state" role="status">{{ state }}</p>
    </template>
  </section>
</template>

<style scoped>
.da-on { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.da-steps { margin: 10px 0; padding-left: 20px; font-size: 13px; color: var(--muted); line-height: 1.6; }
.da-steps b { color: var(--text); }
.da-qr { width: 150px; margin: 0 auto 10px; padding: 6px; border-radius: 10px; background: #fff; }
.da-qr :deep(svg) { display: block; width: 100%; height: auto; }
.da-row { display: flex; gap: 6px; }
.da-row button { display: inline-flex; align-items: center; gap: 6px; }
.da-state { margin: 8px 0 0; font-size: 13px; color: var(--muted); }
</style>
