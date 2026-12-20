// Regole della terapia lunga (20/12/26) che servono anche nel browser: niente database qui.
// La parte che parla col database è in lib/serie.js.

/** Appuntamenti massimi di una terapia, e in tutto per telefono e infermiere (scelte B2 e C1 b). */
export const MAX_SERIE = 20;
/** Prenotazioni singole future al massimo per telefono e infermiere (come prima). */
export const MAX_SINGOLE = 3;
/** Giorni di calendario mostrati quando si scelgono più appuntamenti. */
export const GIORNI_SERIE = 28;

/** Elenco di date controllato: da 2 a MAX_SERIE, tutte valide, senza doppioni, in ordine. */
export function leggiDate(lista) {
  if (!Array.isArray(lista)) return null;
  const date = lista.map((s) => new Date(String(s || "")));
  if (date.length < 2 || date.length > MAX_SERIE) return null;
  if (date.some((d) => isNaN(d.getTime()))) return null;
  const uniche = new Set(date.map((d) => d.getTime()));
  if (uniche.size !== date.length) return null;
  return date.sort((a, b) => a - b);
}

/** Il nuovo orario si accavalla con uno già scelto? (durata in minuti) */
export function siAccavalla(scelti, start, durataMin) {
  const t = new Date(start).getTime();
  const d = durataMin * 60000;
  return scelti.some((s) => {
    const u = new Date(s.start).getTime();
    return t < u + d && u < t + d;
  });
}
