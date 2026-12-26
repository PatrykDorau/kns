<script setup lang="ts">
import { ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { prettyDate, serviceTime } from '@/stores'
import GoLiveModal from './GoLiveModal.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { B_STATUS, PRIVACY, when, ytTitle } from '@/composables/stream/useYouTube'

// Zaplanowane transmisje na kanale: link, tytuł z nabożeństwa, koniec; zaplanowanie transmisji na wybrane nabożeństwo.
const { service, upcoming, forService, ytBusy, copied, copy, refreshFromService, endBroadcast } = useDesk()
const modal = ref<{ plan?: boolean, editId?: string } | null>(null)
</script>

<template>
  <details class="desk-set">
    <summary>Zaplanowane transmisje ({{ upcoming.length }}) <InfoTip>„Zaplanuj” tworzy na kanale zapowiedź transmisji z datą i godziną. Widzowie widzą ją wcześniej i mogą ustawić przypomnienie.</InfoTip></summary>
    <div class="desk-list">
      <div v-for="b in upcoming" :key="b.id" class="desk-bc" :class="{ live: b.status === 'live' }">
        <span class="desk-bc-text">
          <b>{{ b.title }}</b>
          <small>{{ [when(b), PRIVACY[b.privacy] || b.privacy].filter(Boolean).join(' · ') }} · <em>{{ B_STATUS[b.status] || b.status }}</em></small>
        </span>
        <button class="small" title="Kopiuj link do transmisji" @click="copy(b.id, b.url)"><Icon :name="copied === b.id ? 'check' : 'link'" /></button>
        <button v-if="['created', 'ready'].includes(b.status)" class="small" :disabled="ytBusy" title="Zmień tytuł, opis, godzinę i ustawienia" @click="modal = { editId: b.id }">Zmień</button>
        <button v-if="service && b === forService && b.status !== 'live'" class="small" :disabled="ytBusy" title="Ustaw tytuł i opis z wybranego nabożeństwa" @click="refreshFromService(b)">Z nabożeństwa</button>
        <button v-if="['live', 'testing', 'liveStarting'].includes(b.status)" class="small danger" :disabled="ytBusy" @click="endBroadcast(b)">Zakończ</button>
      </div>
      <p v-if="!upcoming.length" class="note">Nie ma zaplanowanych transmisji.</p>
    </div>
    <div class="desk-new">
      <span v-if="service && !forService"><b>{{ ytTitle(service) }}</b><small class="muted">{{ prettyDate(service.date) }}, {{ serviceTime(service) }}</small></span><span v-else class="spacer"></span>
      <button class="small" :disabled="ytBusy" @click="modal = { plan: true }"><Icon name="plus" />Zaplanuj</button>
    </div>
  </details>
  <GoLiveModal v-if="modal" v-bind="modal" @close="modal = null" />
</template>
