// Valori dell'anticipo minimo di prenotazione, condivisi tra server (lib/anticipo.js) e
// pannello (PanelApp.jsx): questo file non tocca il database, si può usare nel browser.
export const ANTICIPI_MINUTI = [60, 120, 180, 360, 720, 1440];
export const ANTICIPO_SENZA_NOTIFICHE = 180;
export const MATTINA_FINO_A = 10 * 60; // orari che iniziano prima delle 10:00
export const SERA_PRIMA_ENTRO = 20 * 60; // ...si prenotano entro le 20:00 del giorno prima

// «1 ora», «3 ore», «24 ore»
export function testoOre(minuti) {
  const ore = Math.round(Number(minuti) / 60);
  return ore === 1 ? "1 ora" : `${ore} ore`;
}
