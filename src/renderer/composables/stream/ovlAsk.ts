// Materiał z Biblioteki jako nakładka: napis — na cały kadr, reszta — okienko PIP. Jedno i drugie na podgląd;
// na wizję wysyła je „Na wizję”, jak każdą zmianę.
import { addPip, showMediaOverlay } from '@/services/studio'
import type { LibraryItem } from '@/types'

export function overlayItem(it: LibraryItem) { if (it.type === 'text') showMediaOverlay(it.id); else addPip(it.id) }
