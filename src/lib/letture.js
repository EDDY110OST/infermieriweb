// Letture degli articoli (17/12/26, richiesta di Eduard): quante volte è stato aperto ogni
// articolo, visibile a tutti sotto il titolo e nelle schede di /articoli.
// Si contano solo le persone: niente motori di ricerca, bot, anteprime dei link
// (WhatsApp, Facebook…), amministratori e l'autore che rilegge il suo articolo.
// Nel database solo numeri per articolo e per giorno (tabella article_views):
// nessun dato personale, nessun cookie.

// Sotto questa soglia il numero non si mostra (scelta di Bruno, B2): un «3 letture»
// in vista fa sembrare il sito vuoto. Il conteggio va avanti lo stesso.
export const LETTURE_SOGLIA = 50;

// Solo programmi automatici. Niente nomi di app o browser usati da persone vere (il browser
// interno di LinkedIn, Pinterest, Yandex Browser…): i loro bot hanno già «bot» nel nome.
const BOT = /bot|crawl|spider|slurp|archiver|scraper|preview|facebookexternalhit|meta-externalagent|embedly|vkshare|lighthouse|pagespeed|headless|phantom|selenium|puppeteer|playwright|pingdom|uptime|statuscake|curl|wget|python|httpclient|okhttp|axios|node-fetch|go-http|java\/|libwww|perl|ruby|php\/|postman|insomnia|google-inspectiontool|googleother|apis-google|mediapartners|feedfetcher|chatgpt-user|claude-user|claude-searchbot|perplexity|bytespider|ccbot|semrush|ahrefs|mj12|dotbot/i;

// Un browser vero dichiara sempre «Mozilla/…». Senza user agent o con uno da bot: non conta.
export function eBot(userAgent) {
  const ua = String(userAgent || "");
  if (!ua || !/mozilla\//i.test(ua)) return true;
  return BOT.test(ua);
}

// Chi NON va contato: bot, richieste che non sono una vera apertura della pagina,
// amministratori, autore dell'articolo.
export function daContare({ request, session, autoreId }) {
  if (request.method !== "GET") return false;
  if (eBot(request.headers.get("user-agent"))) return false;
  // Precaricamenti del browser (link «prefetch»): la pagina non è stata davvero aperta
  const purpose = request.headers.get("sec-purpose") || request.headers.get("purpose") || "";
  if (/prefetch|prerender/i.test(purpose)) return false;
  if (session) {
    if (session.role === "admin" || session.admin_senza_2fa) return false;
    if (autoreId && session.pid === autoreId) return false;
  }
  return true;
}

// «👁 1.234 letture», oppure "" sotto la soglia
export function testoLetture(n) {
  const v = Number(n) || 0;
  if (v < LETTURE_SOGLIA) return "";
  return `👁 ${v.toLocaleString("it-IT")} letture`;
}
