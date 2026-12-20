export const prerender = false;

import { randomBytes } from "node:crypto";
import { sql } from "../../lib/db.js";
import { createSession } from "../../lib/auth.js";
import { sendEmail, emailConvalidaPrenotazione, emailConvalidaSerie } from "../../lib/mailer.js";
import { consenti, ipDa } from "../../lib/ratelimit.js";
import { leggiToken } from "../../lib/cambio.js";
import { avvisoEmail } from "../../lib/email.js";
import { motivoTroppoTardi, giornoEMinutiRoma } from "../../lib/anticipo.js";
import { assicuraSerie, leggiDate, MAX_SERIE, MAX_SINGOLE } from "../../lib/serie.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// POST /api/prenota — crea una prenotazione (paziente, senza account)
export async function POST({ request }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Richiesta non valida" }, 400);
  }

  const professionalId = Number(body.professional_id);
  const serviceId = Number(body.service_id);
  const start = new Date(body.start || "");
  const name = String(body.name || "").trim();
  const phone = String(body.phone || "").trim();
  const email = String(body.email || "").trim();
  const address = String(body.address || "").trim();
  const city = String(body.city || "").trim();
  // Testo esatto della spunta accettata: conservato come prova del consenso (art. 7.1 GDPR)
  const consentText = String(body.consent_text || "").replace(/\s+/g, " ").trim().slice(0, 600);
  // Cambio infermiere: il link firmato dice QUALE prenotazione vecchia questa sostituisce.
  // La vecchia si annulla solo alla convalida della nuova (vedi /api/conferma).
  const cambio = body.cambio ? leggiToken(body.cambio, "cambio") : null;
  const replaces = cambio ? Number(cambio.bid) || null : null;
  // Terapia lunga (20/12/26, lib/serie.js): più appuntamenti in una volta, in body.starts.
  // Ognuno diventa una prenotazione a sé, legata alle altre da series_id.
  const serie = body.starts !== undefined ? leggiDate(body.starts) : null;
  if (body.starts !== undefined && !serie) {
    return json({ error: `Scegli da 2 a ${MAX_SERIE} appuntamenti diversi` }, 400);
  }
  if (serie && replaces) return json({ error: "Per cambiare infermiere si sceglie un appuntamento alla volta" }, 400);
  const starts = serie || [start];

  if (!professionalId || !serviceId || starts.some((d) => isNaN(d.getTime()))) return json({ error: "Dati prenotazione incompleti" }, 400);
  if (name.length < 2 || phone.length < 6) return json({ error: "Nome e telefono sono obbligatori" }, 400);
  if (!email.includes("@") || email.length < 6) return json({ error: "Serve una email valida: riceverai lì la conferma e il link per disdire" }, 400);
  if (!body.privacy) return json({ error: "Conferma di aver letto l'informativa privacy: spunta la casella" }, 400);

  if (!(await consenti(`prenota:${ipDa(request)}`, 10, 60))) {
    return json({ error: "Troppe prenotazioni ravvicinate: riprova più tardi o chiama il professionista" }, 429);
  }
  // Contro le prenotazioni false (scelta C1 b, 20/12/26): al massimo 3 prenotazioni singole
  // future per telefono e infermiere, come prima; gli appuntamenti di una terapia si contano
  // a parte, al massimo 20.
  await assicuraSerie();
  const [{ singole, diSerie }] = await sql`
    SELECT COUNT(*) FILTER (WHERE series_id IS NULL) AS singole,
           COUNT(*) FILTER (WHERE series_id IS NOT NULL) AS "diSerie"
    FROM bookings
    WHERE professional_id = ${professionalId} AND customer_phone = ${phone}
      AND status IN ('active', 'pending') AND start_dt > now()`;
  if (!serie && Number(singole) >= MAX_SINGOLE) {
    return json({ error: "Hai già 3 prenotazioni future con questo professionista: gestiscile dai link ricevuti via email" }, 429);
  }
  if (serie && Number(diSerie) + serie.length > MAX_SERIE) {
    const restano = Math.max(0, MAX_SERIE - Number(diSerie));
    return json({ error: restano
      ? `Con questo professionista hai già ${Number(diSerie)} appuntamenti di terapia in programma: ne puoi aggiungere al massimo ${restano}`
      : `Con questo professionista hai già ${MAX_SERIE} appuntamenti di terapia in programma: gestiscili dai link ricevuti via email` }, 429);
  }

  const [service] = await sql`
    SELECT s.duration_min, s.name AS service_name, s.price_cents, s.catalog_key,
           p.lead_minutes, p.cancel_hours, p.name AS professional_name, p.email AS professional_email,
           p.slug AS professional_slug, p.status,
           EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.professional_id = p.id) AS ha_push
    FROM services s JOIN professionals p ON p.id = s.professional_id
    WHERE s.id = ${serviceId} AND s.professional_id = ${professionalId} AND s.active`;
  if (!service || service.status !== "active") return json({ error: "Servizio non disponibile" }, 404);

  // Le consulenze tra colleghi non riguardano la salute di chi prenota: in quel
  // caso si registra solo il consenso privacy, non quello esplicito dell'art. 9.
  const consulenza = String(service.catalog_key || "").startsWith("consulenza-");
  if (serie && consulenza) return json({ error: "Le consulenze si prenotano una alla volta" }, 400);

  const quandoIt = (d) => d.toLocaleString("it-IT", { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  // stessa regola degli orari mostrati (lib/anticipo.js): anticipo minimo e mattino entro le 20 del giorno prima
  for (const s of starts) {
    const roma = giornoEMinutiRoma(s);
    const tardi = motivoTroppoTardi({ startMs: s.getTime(), dateStr: roma.dateStr, minuti: roma.minuti, nowMs: Date.now(), leadMinutes: service.lead_minutes, haNotifiche: service.ha_push });
    const quale = serie ? ` (${quandoIt(s)})` : "";
    if (tardi === "mattina") {
      return json({ error: `Gli orari prima delle 10 si prenotano entro le 20 del giorno prima: scegli un orario successivo${quale}` }, 409);
    }
    if (tardi) {
      return json({ error: `Orario non più disponibile: scegli uno slot successivo${quale}` }, 409);
    }
  }
  // gli appuntamenti di una terapia non si accavallano fra loro
  const durata = service.duration_min * 60000;
  for (let i = 1; i < starts.length; i++) {
    if (starts[i].getTime() < starts[i - 1].getTime() + durata) {
      return json({ error: `Due appuntamenti si accavallano (${quandoIt(starts[i - 1])} e ${quandoIt(starts[i])}): togline uno` }, 400);
    }
  }

  // 12/11/26: il consenso esplicito è una spunta a parte (body.salute). Senza, niente
  // prenotazione a domicilio: la data si registra solo se la spunta c'è davvero.
  if (!consulenza && body.salute !== true) {
    return json({ error: "Serve il tuo consenso esplicito sul dato di salute: spunta la seconda casella (se non la vedi, aggiorna la pagina)" }, 400);
  }
  const consensoSalute = consulenza ? null : new Date().toISOString();

  // Inserimento atomico, appuntamento per appuntamento: fallisce se l'orario è stato preso
  // nel frattempo. In una terapia, se uno solo non passa, si tolgono quelli appena inseriti
  // (erano in attesa di convalida, nessuno li ha ancora visti) e il paziente ne sceglie un altro.
  const inseriti = [];
  for (const s of starts) {
    const sIso = s.toISOString();
    const eIso = new Date(s.getTime() + durata).toISOString();
    const seriesId = inseriti[0] ?? null;
    const riga = await sql`
      INSERT INTO bookings (professional_id, service_id, start_dt, end_dt, customer_name, customer_phone, customer_email, address, city, status, source, cancel_token, consent_privacy_at, consent_health_at, consent_text, replaces, series_id)
      SELECT ${professionalId}, ${serviceId}, ${sIso}, ${eIso},
             ${name}, ${phone}, ${email}, ${address}, ${city}, 'pending', 'online', ${randomBytes(24).toString("hex")},
             now(), ${consensoSalute}, ${consentText}, ${replaces}, ${seriesId}
      WHERE NOT EXISTS (
        SELECT 1 FROM bookings
        WHERE professional_id = ${professionalId}
          AND (status = 'active' OR (status = 'pending' AND created_at > now() - interval '60 minutes'))
          AND start_dt < ${eIso} AND end_dt > ${sIso}
      ) AND NOT EXISTS (
        SELECT 1 FROM blocks
        WHERE professional_id = ${professionalId}
          AND start_dt < ${eIso} AND end_dt > ${sIso}
      )
      RETURNING id`;
    if (!riga.length) {
      if (inseriti.length) await sql`DELETE FROM bookings WHERE id = ANY(${inseriti}::int[]) AND status = 'pending'`;
      return json({ error: serie
        ? `Ops: l'orario di ${quandoIt(s)} è stato appena preso da qualcun altro. Toglilo dall'elenco e scegline un altro.`
        : "Ops: qualcun altro ha appena prenotato questo orario. Scegline un altro.",
        occupato: sIso }, 409);
    }
    inseriti.push(Number(riga[0].id));
  }
  if (serie) await sql`UPDATE bookings SET series_id = ${inseriti[0]} WHERE id = ${inseriti[0]}`;
  const inserted = [{ id: inseriti[0] }];

  // Email stile Prenotazioni Sbarba, con reply-to incrociato:
  // al paziente (risposte -> professionista) e al professionista (risposte -> paziente)
  const booking = { name, phone, email, address, city, start: starts[0].toISOString() };
  const professional = {
    name: service.professional_name,
    email: service.professional_email,
    slug: service.professional_slug,
    cancel_hours: service.cancel_hours,
  };
  const svc = { name: service.service_name };

  // Double opt-in: al paziente va SOLO l'email di convalida (60 minuti).
  // Il professionista viene avvisato DOPO la convalida: mai disturbato da prenotazioni fantasma.
  const confermaToken = createSession({ scope: "conferma", bid: inserted[0].id }, 60 * 60);
  const confermaLink = `https://infermieriweb.it/conferma?token=${encodeURIComponent(confermaToken)}`;
  const convalida = serie
    ? emailConvalidaSerie({ booking, professional, service: svc, starts: starts.map((d) => d.toISOString()), confermaLink })
    : emailConvalidaPrenotazione({ booking, professional, service: svc, confermaLink });
  const emailedPaziente = await sendEmail({ to: email, toName: name, ...convalida });

  return json({
    ok: true,
    pending: true, // in attesa di convalida via email entro 60 minuti
    booking_id: inserted[0].id,
    // «Ti abbiamo scritto a …: è giusta?» (22/10/26): il paziente vede l'indirizzo e può
    // correggerlo e farsi rimandare la convalida (api/prenota-email.js) per 60 minuti.
    email,
    avviso_email: avvisoEmail(email),
    correggi: createSession({ scope: "correggi", bid: inserted[0].id }, 60 * 60),
    cambio: !!replaces,
    emailed: emailedPaziente,
    professional: service.professional_name,
    service: service.service_name,
    start: starts[0].toISOString(),
    starts: serie ? starts.map((d) => d.toISOString()) : undefined,
  });
}
