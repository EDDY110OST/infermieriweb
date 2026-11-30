// Prove del calcolo «si può prenotare?» (lib/prenotabilita.js) e dei testi dei blocchi: nessun database.
//   NODE_OPTIONS="--import ./scripts/prova-locale/hook.mjs" DATABASE_URL=local node scripts/test-prenotabilita.mjs
// (il hook serve solo perché lib/db.js apre la connessione all'avvio; nessuna query parte)
import { calcolaPrenotabilita } from "../src/lib/prenotabilita.js";
import { motivoTroppoTardi, giornoPrima, giornoEMinutiRoma, anticipoEffettivo } from "../src/lib/anticipo.js";
import { descriviBlocco, durataBlocco, giorniBlocco, sottotitoloBlocco } from "../src/lib/blocchi-testo.js";
const now = new Date("2026-10-08T10:00:00+02:00");
const prof = { id: 1, status: "active", lead_minutes: 60, ha_push: true };
const serv = [{ id: 1, duration_min: 30, price_notte_cents: 0 }];
const orariTutti = [0,1,2,3,4,5,6].map((w) => ({ weekday: w, start_min: 9*60, end_min: 13*60 }));
const iso = (s) => new Date(s).toISOString();
let ok = 0, ko = 0;
const t = (nome, cond, extra = "") => { if (cond) ok++; else { ko++; console.log("KO", nome, extra); } };
let r = calcolaPrenotabilita({ prof, servizi: serv, orari: orariTutti, now });
t("libero oggi", r.prenotabile && r.prima.testo === "oggi alle 11:00", JSON.stringify(r.prima));
r = calcolaPrenotabilita({ prof, servizi: [], orari: orariTutti, now });
t("nessuna prestazione", !r.prenotabile && r.motivi[0].tipo === "nessuna_prestazione");
r = calcolaPrenotabilita({ prof, servizi: serv, orari: [], now });
t("nessun orario", !r.prenotabile && r.motivi[0].tipo === "nessun_orario");
r = calcolaPrenotabilita({ prof, servizi: serv, orari: [], eccezioni: [{ day: "2026-10-12", fasce: [[600, 720]] }], now });
t("solo giorni aperti a mano → prenotabile", r.prenotabile && r.prima.testo.includes("12 ott"), JSON.stringify(r.prima));
const blocco = { id: 2, start_dt: iso("2026-10-05T00:00:00+02:00"), end_dt: iso("2026-12-31T00:00:00+01:00"), reason: "" };
r = calcolaPrenotabilita({ prof, servizi: serv, orari: orariTutti, blocchi: [blocco], now });
t("blocco di mesi", !r.prenotabile && r.motivi[0].tipo === "blocco", JSON.stringify(r.motivi));
t("testo blocco", r.motivi[0].testo.startsWith("Blocco dal lun 5 ottobre 2026 al mer 30 dicembre 2026 (87 giorni)"), r.motivi[0].testo);
const chiusi = Array.from({ length: 30 }, (_, i) => ({ day: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date(now.getTime() + i * 86400000)), fasce: [] }));
r = calcolaPrenotabilita({ prof, servizi: serv, orari: orariTutti, eccezioni: chiusi, now });
t("30 giorni chiusi a mano", !r.prenotabile && r.motivi[0].tipo === "giorni_chiusi" && r.motivi[0].testo.startsWith("30 giorni chiusi uno a uno (dal gio 8 ottobre 2026 al"), JSON.stringify(r.motivi));
r = calcolaPrenotabilita({ prof, servizi: serv, orari: orariTutti, eccezioni: chiusi, blocchi: [blocco], now });
t("blocco + chiusi: due motivi", !r.prenotabile && r.motivi.map((m) => m.tipo).join() === "blocco,giorni_chiusi", JSON.stringify(r.motivi.map((m) => m.tipo)));
r = calcolaPrenotabilita({ prof, servizi: serv, orari: [0,1,2,3,4,5,6].map((w) => ({ weekday: w, start_min: 23*60, end_min: 24*60 })), now });
t("solo notte senza prezzo", !r.prenotabile && r.motivi[0].tipo === "solo_notte", JSON.stringify(r.motivi));
r = calcolaPrenotabilita({ prof, servizi: [{ id: 1, duration_min: 60, price_notte_cents: 0 }], orari: [0,1,2,3,4,5,6].map((w) => ({ weekday: w, start_min: 9*60, end_min: 9*60+30 })), now });
t("fasce corte", !r.prenotabile && r.motivi[0].tipo === "fasce_corte", JSON.stringify(r.motivi));
r = calcolaPrenotabilita({ prof: { ...prof, status: "network" }, servizi: serv, orari: orariTutti, now });
t("network", !r.prenotabile && r.motivi[0].tipo === "non_attivo");
// chiuso a mano un giorno senza orari fissi: NON è una causa
r = calcolaPrenotabilita({ prof, servizi: serv, orari: [{ weekday: 0, start_min: 540, end_min: 780 }], eccezioni: [{ day: "2026-10-10", fasce: [] }], blocchi: [blocco], now });
t("chiuso un sabato senza orari: solo blocco", r.motivi.map((m) => m.tipo).join() === "blocco", JSON.stringify(r.motivi.map((m) => m.tipo)));
// testi dei blocchi
t("descrivi giorni interi", descriviBlocco(blocco.start_dt, blocco.end_dt) === "dal lun 5 ottobre 2026 al mer 30 dicembre 2026 (87 giorni)", descriviBlocco(blocco.start_dt, blocco.end_dt));
t("descrivi ore", descriviBlocco(iso("2026-10-10T14:00:00+02:00"), iso("2026-10-10T16:00:00+02:00")) === "sab 10 ottobre 2026 dalle 14:00 alle 16:00", descriviBlocco(iso("2026-10-10T14:00:00+02:00"), iso("2026-10-10T16:00:00+02:00")));
t("descrivi un giorno intero", descriviBlocco(iso("2026-10-10T00:00:00+02:00"), iso("2026-10-11T00:00:00+02:00")) === "sab 10 ottobre 2026, tutto il giorno", descriviBlocco(iso("2026-10-10T00:00:00+02:00"), iso("2026-10-11T00:00:00+02:00")));
t("descrivi a cavallo", descriviBlocco(iso("2026-10-10T14:00:00+02:00"), iso("2026-10-11T10:00:00+02:00")) === "dal sab 10 ottobre 2026 alle 14:00 al dom 11 ottobre 2026 alle 10:00 (2 giorni)", descriviBlocco(iso("2026-10-10T14:00:00+02:00"), iso("2026-10-11T10:00:00+02:00")));
t("durata ore", durataBlocco(iso("2026-10-10T14:00:00+02:00"), iso("2026-10-10T16:30:00+02:00")) === "2 ore e 30 minuti", durataBlocco(iso("2026-10-10T14:00:00+02:00"), iso("2026-10-10T16:30:00+02:00")));
t("sottotitolo: giorni interi → solo il motivo", sottotitoloBlocco(blocco.start_dt, blocco.end_dt, "ferie") === "ferie", sottotitoloBlocco(blocco.start_dt, blocco.end_dt, "ferie"));
t("sottotitolo: ore → durata e motivo", sottotitoloBlocco(iso("2026-10-10T14:00:00+02:00"), iso("2026-10-10T16:00:00+02:00"), "pausa") === "2 ore · pausa");
t("durata anno 2027", giorniBlocco(iso("2027-01-01T00:00:00+01:00"), iso("2027-12-31T23:59:00+01:00")) === 365);
// ---- anticipo minimo e regola del mattino (30/11/26) ----
t("anticipo: con notifiche vale la scelta", anticipoEffettivo(60, true) === 60);
t("anticipo: senza notifiche almeno 3 ore", anticipoEffettivo(60, false) === 180);
t("anticipo: senza notifiche la scelta più lunga resta", anticipoEffettivo(720, false) === 720);
r = calcolaPrenotabilita({ prof: { ...prof, ha_push: false }, servizi: serv, orari: orariTutti, now });
t("senza notifiche alle 10: oggi niente, domani alle 9", r.prenotabile && r.prima.testo === "domani alle 9:00", JSON.stringify(r.prima));
r = calcolaPrenotabilita({ prof: { ...prof, lead_minutes: 120 }, servizi: serv, orari: orariTutti, now });
t("anticipo 2 ore con notifiche: oggi alle 12", r.prenotabile && r.prima.testo === "oggi alle 12:00", JSON.stringify(r.prima));
const sera = new Date("2026-10-08T21:00:00+02:00");
r = calcolaPrenotabilita({ prof, servizi: serv, orari: orariTutti, now: sera });
t("alle 21: domani prima delle 10 chiuso, alle 10 sì", r.prenotabile && r.prima.testo === "domani alle 10:00", JSON.stringify(r.prima));
const sera19 = new Date("2026-10-08T19:59:00+02:00");
r = calcolaPrenotabilita({ prof, servizi: serv, orari: orariTutti, now: sera19 });
t("alle 19:59: domani alle 9 si prenota ancora", r.prenotabile && r.prima.testo === "domani alle 9:00", JSON.stringify(r.prima));
const mattino7 = new Date("2026-10-08T07:00:00+02:00");
r = calcolaPrenotabilita({ prof, servizi: serv, orari: [0,1,2,3,4,5,6].map((w) => ({ weekday: w, start_min: 8*60, end_min: 13*60 })), now: mattino7 });
t("caso di Eduard: alle 7 per le 8 → no, primo orario oggi alle 10", r.prenotabile && r.prima.testo === "oggi alle 10:00", JSON.stringify(r.prima));
r = calcolaPrenotabilita({ prof, servizi: [{ id: 1, duration_min: 30, price_notte_cents: 5000 }], orari: [0,1,2,3,4,5,6].map((w) => ({ weekday: w, start_min: 5*60, end_min: 7*60 })), now: sera });
t("notte col prezzo: le 5 di domani restano prenotabili alle 21", r.prenotabile && r.prima.testo === "domani alle 5:00", JSON.stringify(r.prima));
const soloMattina = [0,1,2,3,4,5,6].map((w) => ({ weekday: w, start_min: 8*60, end_min: 10*60 }));
r = calcolaPrenotabilita({ prof: { ...prof, lead_minutes: 1440 }, servizi: serv, orari: soloMattina, now: sera, giorni: 2 });
t("tutto coperto dall'anticipo → motivo anticipo nella scheda Orari", !r.prenotabile && r.motivi[0].tipo === "anticipo" && r.motivi[0].dove === "orari", JSON.stringify(r.motivi));
t("giorno prima a cavallo del mese", giornoPrima("2026-12-01") === "2026-11-30" && giornoPrima("2027-01-01") === "2026-12-31" && giornoPrima("2028-03-01") === "2028-02-29");
const g = giornoEMinutiRoma(new Date("2026-10-25T08:30:00+01:00")); // giorno del cambio d'ora
t("ora di Roma nel giorno del cambio d'ora", g.dateStr === "2026-10-25" && g.minuti === 8*60+30, JSON.stringify(g));
const inizio = new Date("2026-03-29T09:00:00+02:00"); // ora legale appena entrata
t("mattina: sera prima alle 20:30 (cambio d'ora) → no", motivoTroppoTardi({ startMs: inizio.getTime(), dateStr: "2026-03-29", minuti: 540, nowMs: new Date("2026-03-28T20:30:00+01:00").getTime(), leadMinutes: 60, haNotifiche: true }) === "mattina");
t("mattina: sera prima alle 19:30 → sì", motivoTroppoTardi({ startMs: inizio.getTime(), dateStr: "2026-03-29", minuti: 540, nowMs: new Date("2026-03-28T19:30:00+01:00").getTime(), leadMinutes: 60, haNotifiche: true }) === null);
console.log(`prove: ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
