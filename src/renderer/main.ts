import { createApp } from 'vue'
import App from '@/App.vue'
import Output from '@/Output.vue'
import '@/styles/style.css'
import '@web/styles/home.css' // strona startowa wspólna ze stroną w przeglądarce
import { initRanges } from '@/utils/suwaki'
import '@/styles/taste.css' // nowy wygląd (true-black-flat, jak strona) — na końcu

initRanges()

// Jedna aplikacja, trzy rodzaje okien: panel (wybór służby i jej widok), obraz dla rzutnika (#output)
// oraz niewidoczne okno, które zamienia slajdy prezentacji PowerPoint na obrazy (#pptx).
if (location.hash.includes('pptx')) import('@/services/pptxRender').then(m => m.renderPptx())
// ukryte okno wizji (koder „Natywny (jak OBS)”): tylko płótno transmisji, stan z pulpitu
else if (location.hash.includes('wizja')) import('@/services/studio/wizja').then(m => m.runWizja())
else createApp(location.hash.includes('output') ? Output : App).mount('#app')
