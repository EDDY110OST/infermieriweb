// Il sito ricorda il comune e la prestazione che il paziente ha cercato (proposta di
// Eduard, 20/12/2026): aprendo la scheda di un infermiere la prestazione è già scelta e il
// comune è già scritto nel modulo; tornando su /cerca ritrova il suo comune.
//
// PRIVACY: tutto resta nel browser del paziente, in sessionStorage. Non va al server,
// non va a Google, e sparisce da solo quando si chiude la scheda del browser (meglio di
// localStorage sui computer di casa usati da più persone). In più scade dopo 2 ore.
// È un dato tecnico che serve al servizio chiesto: non richiede consenso.
//
// Regola delle località (lib/ricerca.js): il comune ricordato serve SOLO a riempire il
// campo o la ricerca; chi esce lo decide sempre lib/ricerca.js. Nel modulo di una scheda
// il comune si scrive solo se è fra le zone di quell'infermiere.

const CHIAVE = "iw_ricerca";
const DURATA_MS = 2 * 60 * 60 * 1000;

function leggiTutto() {
  try {
    const d = JSON.parse(window.sessionStorage.getItem(CHIAVE) || "null");
    if (!d || typeof d !== "object" || !(d.t > Date.now() - DURATA_MS)) return {};
    return d;
  } catch {
    return {};
  }
}

/** { comune?: "Lucca", prestazione?: "prelievo" (catalog_key) } */
export function leggiRicordo() {
  if (typeof window === "undefined") return {};
  const d = leggiTutto();
  return {
    comune: typeof d.comune === "string" && d.comune.length <= 80 ? d.comune : undefined,
    prestazione: typeof d.prestazione === "string" && d.prestazione.length <= 120 ? d.prestazione : undefined,
  };
}

/**
 * Aggiorna il ricordo. Si passano solo le voci da cambiare:
 *   { comune: "Lucca" }            → ricorda il comune
 *   { prestazione: "prelievo" }    → ricorda la prestazione
 *   { prestazione: null }          → la dimentica
 */
export function salvaRicordo(voci) {
  if (typeof window === "undefined") return;
  try {
    const d = { ...leggiTutto() };
    for (const [k, v] of Object.entries(voci)) {
      if (k !== "comune" && k !== "prestazione") continue;
      if (v) d[k] = String(v);
      else delete d[k];
    }
    d.t = Date.now();
    window.sessionStorage.setItem(CHIAVE, JSON.stringify(d));
  } catch { /* navigazione privata o memoria piena: si va avanti senza ricordo */ }
}
