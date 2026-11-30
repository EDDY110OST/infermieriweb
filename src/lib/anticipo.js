// Quanto prima si può prenotare un orario (30/11/26, segnalazione di Eduard: «la gente
// prenota alle 7 di mattina per le 8 e in un'ora l'infermiere non si accorge della mail»).
// UNA sola regola, usata dagli orari pubblici (slots.js), dal controllo «si può prenotare?»
// (prenotabilita.js) e dal salvataggio della prenotazione (api/prenota.js):
//  1. anticipo scelto dall'infermiere nel pannello (scheda Orari): da 1 a 24 ore;
//  2. chi NON ha le notifiche attive su nessun dispositivo ha comunque almeno 3 ore,
//     perché gli arriva solo la mail. Dai dati veri (36 prenotazioni online al 30/11):
//     i ritardi sono tutti di infermieri senza notifiche, mentre chi le ha conferma in
//     pochi minuti e fa più della metà delle prestazioni svolte prenotate all'ultimo;
//  3. gli orari del mattino (dalle 7 alle 10) si prenotano solo entro le 20 del giorno
//     prima. Le fasce notturne (22-7, col prezzo di notte) restano fuori: sono reperibilità.
import { romeDateTime } from "./slots.js";
import { eNotte } from "../data/listino.js";

import { ANTICIPI_MINUTI, ANTICIPO_SENZA_NOTIFICHE, MATTINA_FINO_A, SERA_PRIMA_ENTRO, testoOre } from "../data/anticipo.js";

export { ANTICIPI_MINUTI, ANTICIPO_SENZA_NOTIFICHE, MATTINA_FINO_A, SERA_PRIMA_ENTRO, testoOre };

export function anticipoValido(minuti) {
  return ANTICIPI_MINUTI.includes(Number(minuti));
}

// Anticipo che vale davvero, in minuti
export function anticipoEffettivo(leadMinutes, haNotifiche) {
  const scelto = Number(leadMinutes) || 60;
  return haNotifiche ? scelto : Math.max(scelto, ANTICIPO_SENZA_NOTIFICHE);
}

// «2026-12-01» → «2026-11-30»
export function giornoPrima(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// Giorno (YYYY-MM-DD) e minuti da mezzanotte, ora di Roma, di un istante
export function giornoEMinutiRoma(date) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(date).reduce((acc, x) => ({ ...acc, [x.type]: x.value }), {});
  return { dateStr: `${p.year}-${p.month}-${p.day}`, minuti: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

// È un orario del mattino soggetto alla regola della sera prima?
export function eMattina(minuti) {
  return minuti < MATTINA_FINO_A && !eNotte(minuti);
}

// Perché un orario NON si può più prenotare adesso: null (si può) | "anticipo" | "mattina"
//   startMs: inizio dell'orario · dateStr + minuti: lo stesso inizio, ora di Roma
export function motivoTroppoTardi({ startMs, dateStr, minuti, nowMs, leadMinutes, haNotifiche }) {
  if (startMs < nowMs + anticipoEffettivo(leadMinutes, haNotifiche) * 60000) return "anticipo";
  if (eMattina(minuti) && nowMs >= romeDateTime(giornoPrima(dateStr), SERA_PRIMA_ENTRO).getTime()) return "mattina";
  return null;
}
