// Kod QR z terminem ważności: …/q/<kod> → adres wpisany w aplikacji (Więcej → Kody QR), a po terminie strona „Kod wygasł”.
// Adres i termin sprawdza baza (qr_open w supabase/kody-qr.sql).
export const config = { path: '/q/:kod' }

const SUPABASE = { url: 'https://igkjlgdpvgdeqfqctnnf.supabase.co', key: 'sb_publishable_Ji4v_zRY2OGsMRAWwiis-g_x6WAYCPI' }

export const page = (title, text, status) => new Response(`<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;font:17px/1.5 system-ui,sans-serif;background:#f7f3ec;color:#1f1a15}main{max-width:26em;text-align:center}img{width:72px;height:72px}h1{font-size:26px;margin:16px 0 8px}p{margin:0 0 20px}a{color:inherit}@media(prefers-color-scheme:dark){body{background:#1b1b1b;color:#f3ede3}}</style></head>
<body><main><img src="/znak.png" alt=""><h1>${title}</h1><p>${text}</p><a href="/">Kościół Na Skale</a></main></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })

export default async (req, ctx, get = fetch) => {
  const code = decodeURIComponent(new URL(req.url).pathname.split('/')[2] || '').toLowerCase()
  if (!/^[a-z0-9]{6}$/.test(code)) return page('Nie ma takiego kodu', 'Sprawdź, czy adres jest wpisany w całości.', 404)
  let r = null
  try {
    const res = await get(SUPABASE.url + '/rest/v1/rpc/qr_open', { method: 'POST', headers: { apikey: SUPABASE.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })
    r = res.ok ? await res.json() : null
  } catch { /* brak połączenia z bazą */ }
  if (!r) return page('Nie udało się otworzyć linku', 'Spróbuj jeszcze raz za chwilę.', 502)
  if (r.state === 'ok' && /^https?:\/\//i.test(r.url)) return new Response(null, { status: 302, headers: { Location: r.url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
  if (r.state === 'expired') return page('Ten kod już wygasł', 'Termin ważności minął. Zapytaj osobę, która go udostępniła.', 410)
  return page('Nie ma takiego kodu', 'Mógł zostać usunięty przez autora.', 404)
}
