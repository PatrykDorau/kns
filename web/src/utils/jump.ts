// Przejścia między stronami z podpowiedzią, co tam otworzyć (jednorazowe — strona docelowa czyta i czyści).
export const jump = { tab: '', group: '', mapGroup: '' }
export function takeJump(k: keyof typeof jump) { const v = jump[k]; jump[k] = ''; return v }
