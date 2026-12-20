export const prerender = false;

import { sql } from "../../lib/db.js";
import { readSession, createSession } from "../../lib/auth.js";
import { conTitolo } from "../../lib/appellativo.js";
import { sendEmail, emailConfermaPaziente, emailNotificaProfessionista, emailSostituitoProfessionista, emailConfermaSerie, emailNotificaSerie } from "../../lib/mailer.js";
import { pushToProfessional } from "../../lib/push.js";
import { linkAccetta } from "../../lib/cambio.js";
import { assicuraSerie } from "../../lib/serie.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// POST /api/conferma {token} — convalida una prenotazione pending (double opt-in).
// Solo QUI il professionista viene avvisato (email + push): mai per prenotazioni fantasma.
export async function POST({ request }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "Richiesta non valida" }, 400); }

  const sessione = readSession(body.token || "");
  if (sessione?.scope !== "conferma" || !sessione.bid) {
    return json({ error: "Link di convalida non valido o scaduto: se sono passati più di 60 minuti, la prenotazione si è annullata da sola. Puoi prenotare di nuovo." }, 400);
  }

  await assicuraSerie();
  const [b] = await sql`
    SELECT b.id, b.series_id, b.status, b.created_at, b.start_dt, b.customer_name, b.customer_phone,
           b.customer_email, b.address, b.city, b.cancel_token, b.professional_id, b.replaces,
           s.name AS service_name, s.catalog_key AS service_key, p.name AS professional_name, p.full_name AS professional_full_name, p.gender AS professional_gender, p.email AS professional_email,
           p.slug AS professional_slug, p.cancel_hours
    FROM bookings b
    JOIN services s ON s.id = b.service_id
    JOIN professionals p ON p.id = b.professional_id
    WHERE b.id = ${sessione.bid}`;
  if (!b) return json({ error: "Prenotazione non trovata" }, 404);

  if (b.status === "active") {
    const quanti = b.series_id ? Number((await sql`SELECT COUNT(*)::int AS n FROM bookings WHERE series_id = ${b.series_id} AND status = 'active'`)[0].n) : 0;
    return json({ ok: true, gia_convalidata: true, cancel_token: b.cancel_token, quanti: quanti > 1 ? quanti : undefined });
  }
  if (b.status === "cancelled" || b.status === "expired") {
    return json({ error: "Questa prenotazione è stata annullata: puoi prenotare di nuovo quando vuoi." }, 410);
  }

  // Terapia lunga (lib/serie.js): il token porta il primo appuntamento; un tocco li convalida tutti
  if (b.series_id && Number(b.series_id) === Number(b.id)) return convalidaSerie(b);

  // convalida atomica: solo se ancora pending e dentro la finestra dei 60 minuti
  const ok = await sql`
    UPDATE bookings SET status = 'active'
    WHERE id = ${b.id} AND status = 'pending' AND created_at > now() - interval '60 minutes'
    RETURNING id`;
  if (!ok.length) {
    await sql`UPDATE bookings SET status = 'expired' WHERE id = ${b.id} AND status = 'pending'`;
    return json({ error: "Sono passati più di 60 minuti: l'orario è tornato disponibile. Puoi prenotare di nuovo." }, 410);
  }

  const booking = {
    name: b.customer_name, phone: b.customer_phone, email: b.customer_email,
    address: b.address, city: b.city, start: new Date(b.start_dt).toISOString(),
  };
  // Nella conferma il paziente ha diritto al nome COMPLETO di chi verrà a casa
  const professional = {
    name: b.professional_full_name ? conTitolo(b.professional_full_name) : b.professional_name,
    email: b.professional_email,
    slug: b.professional_slug, cancel_hours: b.cancel_hours,
  };
  const svc = { name: b.service_name, consulenza: String(b.service_key || "").startsWith("consulenza-") };

  // al paziente: la conferma definitiva con link di gestione e area personale
  const areaToken = createSession({ scope: "paziente", email: String(b.customer_email).trim().toLowerCase() }, 60 * 60 * 24 * 30);
  const areaLink = `https://infermieriweb.it/le-mie-prenotazioni?token=${encodeURIComponent(areaToken)}`;
  const conferma = emailConfermaPaziente({ booking, professional, service: svc, cancelToken: b.cancel_token, areaLink });
  await sendEmail({ to: b.customer_email, toName: b.customer_name, replyTo: professional.email || undefined, ...conferma });

  // SOLO ORA il professionista: email (col tasto «Confermo che ci sarò») + push
  if (professional.email) {
    const notifica = emailNotificaProfessionista({ booking, service: svc, accettaLink: linkAccetta(b.id) });
    await sendEmail({ to: professional.email, toName: professional.name, replyTo: b.customer_email, ...notifica });
  }

  // Cambio infermiere: questa prenotazione ne sostituisce una vecchia → la vecchia si
  // annulla da sola (se era ancora attiva) e il vecchio infermiere viene avvisato.
  if (b.replaces) {
    const [vecchia] = await sql`
      SELECT b.id, b.status, b.start_dt, b.customer_name, b.professional_id,
             s.name AS service_name, p.name AS professional_name, p.email AS professional_email
      FROM bookings b JOIN services s ON s.id = b.service_id JOIN professionals p ON p.id = b.professional_id
      WHERE b.id = ${b.replaces}`;
    if (vecchia) {
      await sql`UPDATE bookings SET replaced_by = ${b.id} WHERE id = ${vecchia.id}`;
      if (vecchia.status === "active") {
        await sql`
          UPDATE bookings SET status = 'cancelled', cancelled_by = 'paziente', cancelled_at = now()
          WHERE id = ${vecchia.id} AND status = 'active'`;
        if (vecchia.professional_email) {
          const avviso = emailSostituitoProfessionista({
            booking: { name: vecchia.customer_name, start: vecchia.start_dt },
            service: { name: vecchia.service_name },
          });
          await sendEmail({ to: vecchia.professional_email, toName: vecchia.professional_name, ...avviso });
        }
        const quandoVecchia = new Date(vecchia.start_dt).toLocaleString("it-IT", {
          timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
        });
        await pushToProfessional(vecchia.professional_id, {
          title: "❌ Il paziente ha scelto un altro infermiere",
          // 12/11/26 (privacy): niente nome del paziente né prestazione, la notifica si legge a telefono bloccato
          body: `${quandoVecchia}. L'orario è tornato libero: i dettagli sono in agenda.`,
          tag: `booking-${vecchia.id}`,
        });
      }
    }
  }
  const quando = new Date(b.start_dt).toLocaleString("it-IT", {
    timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  await pushToProfessional(b.professional_id, {
    title: "📅 Nuova prenotazione",
    // 12/11/26 (privacy): niente nome del paziente né prestazione, la notifica si legge a telefono bloccato
    body: `${quando}. Apri l'agenda per vedere chi è e cosa serve.`,
    tag: `booking-${b.id}`,
  });

  return json({ ok: true, cancel_token: b.cancel_token });
}

// Convalida di una terapia: tutti gli appuntamenti insieme, poi UNA email al paziente (con il
// link di disdetta di ciascuno), UNA all'infermiere (con «Ci sarò» per ciascuno) e UNA notifica.
async function convalidaSerie(b) {
  const attivati = await sql`
    UPDATE bookings SET status = 'active'
    WHERE (id = ${b.id} OR series_id = ${b.id}) AND status = 'pending' AND created_at > now() - interval '60 minutes'
    RETURNING id, start_dt, cancel_token`;
  if (!attivati.length) {
    await sql`UPDATE bookings SET status = 'expired' WHERE (id = ${b.id} OR series_id = ${b.id}) AND status = 'pending'`;
    return json({ error: "Sono passati più di 60 minuti: gli orari sono tornati disponibili. Puoi prenotare di nuovo." }, 410);
  }
  const appuntamenti = attivati
    .map((r) => ({ id: Number(r.id), start: new Date(r.start_dt).toISOString(), cancelToken: r.cancel_token, accettaLink: linkAccetta(Number(r.id)) }))
    .sort((x, y) => x.start.localeCompare(y.start));

  const booking = {
    name: b.customer_name, phone: b.customer_phone, email: b.customer_email,
    address: b.address, city: b.city, start: appuntamenti[0].start,
  };
  const professional = {
    name: b.professional_full_name ? conTitolo(b.professional_full_name) : b.professional_name,
    email: b.professional_email,
    slug: b.professional_slug, cancel_hours: b.cancel_hours,
  };
  const svc = { name: b.service_name };

  const areaToken = createSession({ scope: "paziente", email: String(b.customer_email).trim().toLowerCase() }, 60 * 60 * 24 * 30);
  const areaLink = `https://infermieriweb.it/le-mie-prenotazioni?token=${encodeURIComponent(areaToken)}`;
  const conferma = emailConfermaSerie({ booking, professional, service: svc, appuntamenti, areaLink });
  await sendEmail({ to: b.customer_email, toName: b.customer_name, replyTo: professional.email || undefined, ...conferma });

  if (professional.email) {
    const notifica = emailNotificaSerie({ booking, service: svc, appuntamenti });
    await sendEmail({ to: professional.email, toName: professional.name, replyTo: b.customer_email, ...notifica });
  }

  const primo = new Date(appuntamenti[0].start).toLocaleString("it-IT", {
    timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  await pushToProfessional(b.professional_id, {
    title: `📅 Nuova terapia: ${appuntamenti.length} appuntamenti`,
    // privacy: niente nome del paziente né prestazione, la notifica si legge a telefono bloccato
    body: `Il primo è ${primo}. Apri l'agenda per vedere chi è e le date.`,
    tag: `serie-${b.id}`,
  });

  const head = appuntamenti.find((a) => a.id === Number(b.id)) || appuntamenti[0];
  return json({ ok: true, cancel_token: head.cancelToken, quanti: appuntamenti.length });
}
