// Ile jeszcze ważne są dodatki do wydarzenia (pytania Q&A, ankiety): otwarte do 30 dni po wydarzeniu, potem archiwum
// (tylko do odczytu), po roku w archiwum znikają. Zwraca { archived, text } do pokazania przy module.
const day = (d: string | Date) => new Date(d).toLocaleDateString('pl', { day: 'numeric', month: 'long', year: new Date(d).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })
const days = (n: number) => (n === 1 ? '1 dzień' : n + ' dni')
export function validity(expires?: string | null, purge?: string | null) {
  if (!expires) return { archived: false, text: '' }
  const end = new Date(expires), left = Math.ceil((end.getTime() - Date.now()) / 86400000)
  if (left > 0) return { archived: false, text: 'Otwarte jeszcze ' + days(left) + ' (do ' + day(end) + '), potem trafi do archiwum.' }
  const gone = purge ? new Date(purge) : new Date(end.getTime() + 365 * 86400000)
  return { archived: true, text: 'W archiwum — tylko do odczytu. Zniknie ' + day(gone) + '.' }
}
