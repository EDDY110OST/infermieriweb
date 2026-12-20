import { sql } from "./db.js";

// Terapia lunga (proposta di Eduard, scelte di Bruno 20/12/26): il paziente sceglie dal
// calendario i giorni uno per uno (fino a MAX_SERIE appuntamenti) e li manda tutti insieme.
// Ogni appuntamento resta una prenotazione a sé, col suo link per disdire e il suo tasto
// «Confermo che ci sarò» per l'infermiere (che li conferma uno per uno). Li tiene insieme
// bookings.series_id = id del primo appuntamento della serie (NULL = prenotazione singola).
// Serve a mandare UNA sola email di convalida, di conferma e di «scegli un altro infermiere».
//
// Limite contro le prenotazioni false (scelta C1 b): le prenotazioni singole restano al
// massimo 3 future per telefono e infermiere; le terapie al massimo MAX_SERIE.
//
// La colonna si crea da sola al primo uso (come lib/letture-db.js): il database di Render
// non è raggiungibile da fuori, quindi niente migrazione a mano. Stesso schema in db/schema.sql.

export { MAX_SERIE, MAX_SINGOLE, GIORNI_SERIE, leggiDate } from "./serie-regole.js";

let pronta = null;

async function crea() {
  await sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS series_id integer`;
  await sql`CREATE INDEX IF NOT EXISTS ix_bookings_series ON bookings USING btree (series_id) WHERE series_id IS NOT NULL`;
}

/** Una sola creazione per processo; se fallisce si riprova alla richiesta successiva. */
export function assicuraSerie() {
  if (!pronta) pronta = crea().catch((e) => { pronta = null; throw e; });
  return pronta;
}
