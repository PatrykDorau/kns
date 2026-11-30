// Opisy z prostym formatowaniem (edytor RichEditor): zwykły tekst ze znacznikami jak w Markdown — stare opisy (bez znaczników)
// wyglądają jak dotąd, a w kalendarzu, newsletterze i aplikacji na komputer znaczniki zostają czytelne.
//   ## Nagłówek   ### Mniejszy nagłówek   - punkt   1. punkt numerowany   > wyróżniony cytat
//   **pogrubienie**   *kursywa*   [tekst](https://adres)   https://adres (sam staje się linkiem)
// Najpierw cały tekst jest uciekany (bez HTML od użytkownika), dopiero potem znaczniki zamieniane na bezpieczne elementy.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inline(raw: string) {
  const links: string[] = []
  let s = esc(raw)
    // [tekst](https://…) — tylko http(s) i mailto
    .replace(/\[([^\]\n]{1,200})\]\(((?:https?:\/\/|mailto:)[^\s)]{1,500})\)/g, (_, t, u) => { links.push('<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>'); return '\u0000' + (links.length - 1) + '\u0000' })
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]{2,500})/g, (_, p, u) => { const trail = /[.,;:!?]$/.test(u) ? u.slice(-1) : ''; const url = trail ? u.slice(0, -1) : u; links.push('<a href="' + url + '" target="_blank" rel="noopener">' + url.replace(/^https?:\/\/(www\.)?/, '') + '</a>'); return p + '\u0000' + (links.length - 1) + '\u0000' + trail })
    .replace(/\*\*(?=\S)([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]+?)\*(?!\w)/g, '$1<em>$2</em>')
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => links[+i])
  return s
}

export function renderRich(text?: string | null) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | '' = '', para: string[] = []
  const flushPara = () => { if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = [] } }
  const closeList = () => { if (list) { out.push('</' + list + '>'); list = '' } }
  for (const line of lines) {
    const t = line.trim()
    let m
    if (!t) { flushPara(); closeList(); continue }
    if ((m = t.match(/^(#{2,3})\s+(.+)$/))) { flushPara(); closeList(); out.push(m[1].length === 2 ? '<h4>' + inline(m[2]) + '</h4>' : '<h5>' + inline(m[2]) + '</h5>'); continue }
    if ((m = t.match(/^[-*•]\s+(.+)$/)) || (m = t.match(/^(\d{1,3})[.)]\s+(.+)$/))) {
      const kind = /^\d/.test(t) ? 'ol' : 'ul'
      flushPara(); if (list !== kind) { closeList(); out.push('<' + kind + '>'); list = kind }
      out.push('<li>' + inline(m[m.length - 1]) + '</li>'); continue
    }
    if ((m = t.match(/^>\s?(.*)$/))) { flushPara(); closeList(); out.push('<blockquote>' + inline(m[1]) + '</blockquote>'); continue }
    closeList(); para.push(inline(line))
  }
  flushPara(); closeList()
  return out.join('')
}

// bez znaczników — do krótkich podglądów na listach i kartach
export function plainRich(text?: string | null) {
  return String(text || '')
    .replace(/^\s*#{2,3}\s+/gm, '').replace(/^\s*[-*•]\s+/gm, '• ').replace(/^\s*>\s?/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1$2')
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^\s)]+\)/g, '$1')
}
