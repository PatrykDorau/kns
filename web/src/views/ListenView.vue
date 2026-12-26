<script lang="ts">
// @ts-nocheck — szablon przeniesiony z App.vue; stan i działania wspólne (useApp)
import { defineComponent } from 'vue'
import { useApp } from '@/composables/useApp'
import EmptyState from '@/components/EmptyState.vue'

// ListenView
export default defineComponent({ components: { EmptyState }, setup: () => useApp() })
</script>

<template>
  <p v-if="listenYt || listenSp" class="listen-intro">Chciałbyś poznać bliżej to, czym żyjemy? Kazania i uwielbienie — do obejrzenia i posłuchania.</p>
  <div class="listen-grid">
    <section v-if="listenYt || isChannelLink(listen.youtube)" class="listen-card">
      <div class="lc-head"><b>YouTube</b><a v-if="listen.youtubeMore || listen.youtube" class="lc-more" :href="listen.youtubeMore || listen.youtube" target="_blank" rel="noopener">więcej</a></div>
      <p v-if="listenLatest" class="lc-title">Najnowsze: {{ listenLatest.title }}</p>
      <div v-if="listenYt" class="lc-video"><iframe :src="listenYt" title="YouTube — Kościół Na Skale" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>
    </section>
    <section v-if="listenSp" class="listen-card">
      <div class="lc-head"><b>Spotify</b><a class="lc-more" :href="listen.spotify" target="_blank" rel="noopener">więcej</a></div>
      <iframe class="lc-spotify" :src="listenSp" title="Spotify — Kościół Na Skale" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>
    </section>
  </div>
  <EmptyState v-if="!listenYt && !listenSp" icon="play" :title="canManage ? 'Dodaj kanał YouTube albo Spotify' : 'Wkrótce kazania do posłuchania'" :text="canManage ? 'Po wklejeniu linków wszyscy obejrzą i posłuchają kazań właśnie tutaj.' : 'Kazania i uwielbienie z YouTube i Spotify pojawią się w tym miejscu.'"><button v-if="canManage" class="primary" @click="openLinksAdmin"><svg class="i"><use href="#link"/></svg>Dodaj linki</button></EmptyState>
  <button v-else-if="canManage" class="own-size" style="margin-top:16px" @click="openLinksAdmin"><svg class="i"><use href="#pencil"/></svg>Zmień linki</button>
</template>
