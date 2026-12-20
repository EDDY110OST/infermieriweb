// Email transazionali via Brevo. Senza BREVO_API_KEY le email non partono
// (viene loggato) ma il flusso non si rompe: l'API risponde emailed=false.

const API_KEY = process.env.BREVO_API_KEY || "";
const FROM_EMAIL = process.env.EMAIL_FROM || "prenotazioni@infermieriweb.it";
const FROM_NAME = process.env.EMAIL_FROM_NAME || "InfermieriWeb";
const SITE = "https://infermieriweb.it";
// Casella di assistenza: le email partono da un mittente automatico che NON riceve,
// quindi ogni email dice a chi scrivere davvero.
export const ASSISTENZA_EMAIL = process.env.EMAIL_ASSISTENZA || "info@infermieriweb.it";

// A chi arrivano gli avvisi per gli amministratori (nuova candidatura, nuovo articolo da
// approvare): una sola lista per tutti gli avvisi, così non si dimentica nessuno.
export const EMAIL_AVVISI_ADMIN = ["infermieri.ef@gmail.com"];

// Piè di pagina delle risposte. Il mittente (prenotazioni@) NON è una casella:
// se l'email ha un replyTo le risposte arrivano a una persona vera, altrimenti
// si perderebbero — e allora va detto chiaro dove scrivere.
const NOTA_CON_RISPOSTA = `Puoi rispondere a questa email: la risposta arriva direttamente alla persona
  che segue il tuo appuntamento. Per assistenza sulla piattaforma scrivi invece a
  <a href="mailto:${ASSISTENZA_EMAIL}" style="color: #00897b;">${ASSISTENZA_EMAIL}</a>.`;

const NOTA_NO_REPLY = `<strong style="color: #5c7280;">Questa è un'email automatica: non rispondere a questo
  indirizzo</strong>, le risposte non vengono lette da nessuno. Per assistenza scrivi a
  <a href="mailto:${ASSISTENZA_EMAIL}" style="color: #00897b;">${ASSISTENZA_EMAIL}</a>.`;

export async function sendEmail(opzioni) {
  return (await sendEmailDettaglio(opzioni)).ok;
}

// Come sendEmail, ma dice anche PERCHÉ un invio non è riuscito (serve all'elenco delle
// email non partite in «Scrivi agli infermieri»).
export async function sendEmailDettaglio({ to, toName, subject, html, replyTo }) {
  html = String(html).replace("{{NOTA_RISPOSTE}}", replyTo ? NOTA_CON_RISPOSTA : NOTA_NO_REPLY);
  if (!API_KEY) {
    console.log(`[mailer] BREVO_API_KEY assente: email NON inviata a ${to} ("${subject}")`);
    return { ok: false, errore: "servizio email non configurato" };
  }
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email: to, name: toName || undefined }],
        ...(replyTo ? { replyTo: { email: replyTo } } : {}),
        subject,
        htmlContent: html,
      }),
    });
    if (r.ok) return { ok: true };
    const testo = await r.text().catch(() => "");
    console.error("[mailer] Brevo ha risposto", r.status, testo);
    let motivo = testo;
    try { motivo = JSON.parse(testo).message || testo; } catch { /* testo semplice */ }
    return { ok: false, errore: `Brevo ${r.status}${motivo ? ": " + String(motivo).slice(0, 160) : ""}` };
  } catch (err) {
    console.error("[mailer] errore invio:", err.message);
    return { ok: false, errore: `rete: ${err.message}` };
  }
}

const PIEDE_STANDARD = `
    <p style="color: #7b909b; font-size: 12px; margin-top: 28px; border-top: 1px solid #e3ecec; padding-top: 14px;">
      {{NOTA_RISPOSTE}}
    </p>
    <p style="color: #7b909b; font-size: 12px; margin-top: 10px;">
      InfermieriWeb.it — la piattaforma che mette in contatto pazienti e professionisti sanitari.
      La prenotazione è gratuita: il compenso si regola direttamente con il professionista.
    </p>`;

// Piè di pagina delle comunicazioni agli infermieri («Scrivi agli infermieri»): le
// risposte arrivano a noi (replyTo = casella di assistenza), niente nota sugli appuntamenti.
export const PIEDE_COMUNICAZIONE = `
    <p style="color: #7b909b; font-size: 12px; margin-top: 28px; border-top: 1px solid #e3ecec; padding-top: 14px;">
      Puoi rispondere a questa email: la risposta arriva a noi, a
      <a href="mailto:${ASSISTENZA_EMAIL}" style="color: #00897b;">${ASSISTENZA_EMAIL}</a>.<br>
      Ricevi questa email perché sei iscritto come professionista su InfermieriWeb.
    </p>`;

export const layout = (contenuto, piede = PIEDE_STANDARD) => `
<div style="font-family: Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; color: #10222e;">
  <div style="background: linear-gradient(120deg, #0b3954, #00897b); border-radius: 14px 14px 0 0; padding: 22px 26px;">
    <span style="color: #fff; font-size: 20px; font-weight: bold;">InfermieriWeb.it</span>
  </div>
  <div style="border: 1px solid #e3ecec; border-top: none; border-radius: 0 0 14px 14px; padding: 26px;">
    ${contenuto}
    ${piede}
  </div>
</div>`;

const dataEstesa = (iso) =>
  new Date(iso).toLocaleString("it-IT", {
    timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });

export function emailConfermaPaziente({ booking, professional, service, cancelToken, areaLink }) {
  const linkDisdetta = `${SITE}/prenotazione?token=${cancelToken}`;
  return {
    subject: `Prenotazione confermata: ${service.name} — ${dataEstesa(booking.start)}`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Prenotazione confermata ✅</h2>
      <p>Ciao ${booking.name},</p>
      <p>la tua prenotazione è stata registrata e il professionista è stato avvisato:</p>
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Professionista</td><td style="font-weight: bold;">${professional.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Quando</td><td style="font-weight: bold; text-transform: capitalize;">${dataEstesa(booking.start)}</td></tr>
        ${booking.address ? `<tr><td style="padding: 5px 0; color: #7b909b;">Dove</td><td style="font-weight: bold;">${booking.address}${booking.city ? ", " + booking.city : ""}</td></tr>` : ""}
        ${service.consulenza ? `<tr><td style="padding: 5px 0; color: #7b909b;">Modalità</td><td style="font-weight: bold;">Online o per telefono (consulenza a ora): vi accordate sul canale col recapito qui sotto</td></tr>` : ""}
      </table>
      <p>Se non puoi più essere presente, ti chiediamo di disdire (è gratuito):</p>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${linkDisdetta}" style="background: #00897b; color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 999px; font-weight: bold;">Gestisci o disdici la prenotazione</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">La disdetta online è possibile fino a ${professional.cancel_hours || 4} ore prima dell'appuntamento. Per qualsiasi necessità puoi rispondere a questa email: arriverà direttamente al professionista.</p>
      ${areaLink ? `
      <div style="margin-top: 22px; padding: 16px 18px; background: #f0fdfa; border-radius: 12px;">
        <p style="margin: 0 0 10px; font-weight: bold; color: #0b3954;">Vuoi ritrovare le tue prenotazioni quando vuoi?</p>
        <p style="margin: 0 0 12px; font-size: 14px;">Con il tuo link personale le vedi tutte in un posto solo e riprenoti lo stesso professionista in due tocchi. Senza password: basta la tua email.</p>
        <p style="margin: 0;"><a href="${areaLink}" style="color: #00897b; font-weight: bold;">Apri "Le mie prenotazioni" →</a></p>
      </div>` : ""}
    `),
  };
}

export function emailConvalidaPrenotazione({ booking, professional, service, confermaLink }) {
  return {
    subject: `Convalida la tua prenotazione entro 60 minuti — ${service.name}`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Un ultimo passo: convalida la prenotazione ⏳</h2>
      <p>Ciao ${booking.name},</p>
      <p>abbiamo riservato per te questo appuntamento:</p>
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Professionista</td><td style="font-weight: bold;">${professional.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Quando</td><td style="font-weight: bold; text-transform: capitalize;">${dataEstesa(booking.start)}</td></tr>
      </table>
      <p><strong>Per renderlo definitivo premi il tasto qui sotto entro 60 minuti</strong>:
      dopo, l'orario torna disponibile per gli altri pazienti.</p>
      <p style="text-align: center; margin: 26px 0;">
        <a href="${confermaLink}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 17px 38px; border-radius: 999px; font-weight: bold; font-size: 17px;">✓ Convalida la prenotazione</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">Questo passaggio ci serve per verificare che la tua email sia
      corretta e proteggere l'agenda dei professionisti dalle prenotazioni false. Se non hai richiesto tu
      questa prenotazione, ignora questa email: si annullerà da sola.</p>
    `),
  };
}

export function emailNotificaProfessionista({ booking, service, accettaLink }) {
  return {
    subject: `Nuova prenotazione: ${service.name} — ${dataEstesa(booking.start)}`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Hai una nuova prenotazione 📅</h2>
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Quando</td><td style="font-weight: bold; text-transform: capitalize;">${dataEstesa(booking.start)}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Paziente</td><td style="font-weight: bold;">${booking.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Telefono</td><td style="font-weight: bold;">${booking.phone}</td></tr>
        ${booking.email ? `<tr><td style="padding: 5px 0; color: #7b909b;">Email</td><td style="font-weight: bold;">${booking.email}</td></tr>` : ""}
        ${booking.address ? `<tr><td style="padding: 5px 0; color: #7b909b;">Indirizzo</td><td style="font-weight: bold;">${booking.address}${booking.city ? ", " + booking.city : ""}</td></tr>` : ""}
        ${service.consulenza ? `<tr><td style="padding: 5px 0; color: #7b909b;">Modalità</td><td style="font-weight: bold;">Online o per telefono (consulenza a ora): contatta tu il collega per accordarvi sul canale</td></tr>` : ""}
      </table>
      ${accettaLink ? `
      <div style="background: #f0fdfa; border: 1px solid #ccebe6; border-radius: 12px; padding: 16px 18px; margin: 18px 0;">
        <p style="margin: 0 0 6px; font-weight: bold; color: #0b3954; font-size: 16px;">Ci sarai? Dillo al paziente con un tocco.</p>
        <p style="margin: 0 0 12px; font-size: 14px; color: #46626e;">Premi il tasto: il paziente sa che hai visto la prenotazione.
        Se non lo premi entro 24 ore, gli proponiamo di scegliere un altro infermiere.
        La prenotazione resta tua finché il paziente non sceglie un altro infermiere.</p>
        <p style="text-align: center; margin: 0;">
          <a href="${accettaLink}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 32px; border-radius: 999px; font-weight: bold; font-size: 16px;">✓ Confermo che ci sarò</a>
        </p>
      </div>` : ""}
      <p style="text-align: center; margin: 22px 0;">
        <a href="${SITE}/area-professionisti" style="background: ${accettaLink ? "#0b3954" : "#00897b"}; color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 999px; font-weight: bold;">Apri la tua agenda</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">Rispondendo a questa email scrivi direttamente al paziente.</p>
    `),
  };
}

// Al vecchio infermiere, quando il paziente ha convalidato una prenotazione con un altro
export function emailSostituitoProfessionista({ booking, service }) {
  return {
    subject: `Prenotazione annullata: il paziente ha scelto un altro infermiere — ${dataEstesa(booking.start)}`,
    html: layout(`
      <h2 style="color: #dc2626; margin-top: 0;">Il paziente ha scelto un altro infermiere</h2>
      <p>Il paziente <strong>${booking.name}</strong> ha prenotato la stessa prestazione con un altro infermiere.
      La sua prenotazione con te è annullata:</p>
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Quando era</td><td style="font-weight: bold; text-transform: capitalize;">${dataEstesa(booking.start)}</td></tr>
      </table>
      <p style="color: #7b909b; font-size: 13px;">L'orario è tornato libero nella tua agenda. Per non perdere le prossime prenotazioni,
      premi «Confermo che ci sarò» appena ne arriva una: così il paziente sa che hai visto.</p>
    `),
  };
}

export function emailDisdettaProfessionista({ booking, service }) {
  return {
    subject: `Disdetta: ${service.name} — ${dataEstesa(booking.start)}`,
    html: layout(`
      <h2 style="color: #dc2626; margin-top: 0;">Prenotazione disdetta</h2>
      <p>Il paziente <strong>${booking.name}</strong> ha disdetto:</p>
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Quando era</td><td style="font-weight: bold; text-transform: capitalize;">${dataEstesa(booking.start)}</td></tr>
      </table>
      <p style="color: #7b909b; font-size: 13px;">Lo slot è tornato automaticamente disponibile online.</p>
    `),
  };
}

export function emailDisdettaPaziente({ booking, professional, service, cambioLink }) {
  return {
    subject: `Il tuo appuntamento è stato annullato: ${service.name} — ${dataEstesa(booking.start)}`,
    html: layout(`
      <h2 style="color: #dc2626; margin-top: 0;">Appuntamento annullato</h2>
      <p>Ciao ${booking.name},</p>
      <p>ci dispiace: <strong>${professional.name}</strong> ha dovuto annullare l'appuntamento
      di <strong style="text-transform: capitalize;">${dataEstesa(booking.start)}</strong> (${service.name}).</p>
      ${cambioLink ? `
      <p>Puoi scegliere subito un altro infermiere della tua zona che fa la stessa prestazione.
      Non costa nulla e ci vuole un minuto:</p>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${cambioLink}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 32px; border-radius: 999px; font-weight: bold; font-size: 16px;">Scegli un altro infermiere</a>
      </p>
      <p>Oppure prenota un nuovo orario con ${professional.name}:
      <a href="${SITE}/p/${professional.slug}" style="color: #00897b; font-weight: bold;">apri la sua scheda</a>.</p>` : `
      <p>Puoi prenotare un nuovo orario in ogni momento:</p>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${SITE}/p/${professional.slug}" style="background: #00897b; color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 999px; font-weight: bold;">Prenota un nuovo orario</a>
      </p>`}
      <p style="color: #7b909b; font-size: 13px;">Rispondendo a questa email scrivi direttamente al professionista.</p>
    `),
  };
}

// Benvenuto RIMANDATO (7/10/26, «Correggi email e rimanda il benvenuto»): nessuna
// password in chiaro. resetLink = tasto per sceglierne una (vale oreLink ore, una volta).
//  - passwordScelta = l'aveva scelta lui in candidatura → resta quella; il tasto serve
//    solo se l'ha dimenticata;
//  - altrimenti (password temporanea) → il tasto è il modo per sceglierla.
// nPrestazioni (13/10/26): quante prestazioni la scheda ha GIÀ, scelte in candidatura.
// Con almeno una, i «5 passi» lasciano il posto a un solo passo: l'orario settimanale.
export function emailBenvenutoProfessionista({ name, email, passwordTemporanea, slug, senzaPiva = false, resetLink = "", passwordScelta = true, rimandato = false, emailCambiata = true, oreLink = 72, nPrestazioni = 0 }) {
  const rigaPassword = resetLink
    ? `<tr><td style="padding: 10px 14px; color: #7b909b;">Password</td><td style="padding: 10px 0; font-weight: bold;">${passwordScelta ? "quella che hai scelto tu (non cambia)" : "la scegli tu con il tasto qui sotto"}</td></tr>`
    : passwordTemporanea
      ? `<tr><td style="padding: 10px 14px; color: #7b909b;">Password temporanea</td><td style="padding: 10px 0; font-weight: bold;">${passwordTemporanea}</td></tr>`
      : `<tr><td style="padding: 10px 14px; color: #7b909b;">Password</td><td style="padding: 10px 0; font-weight: bold;">quella che hai scelto in registrazione</td></tr>`;
  const tastoPassword = resetLink ? `
        <p style="text-align: center; margin: 18px 0 6px;">
          <a href="${resetLink}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 28px; border-radius: 999px; font-weight: bold; font-size: 16px;">${passwordScelta ? "Hai dimenticato la password? Scegline una nuova" : "Scegli la tua password"}</a>
        </p>
        <p style="color: #7b909b; font-size: 13px; text-align: center; margin: 0 0 14px;">${passwordScelta ? "Se la ricordi, non devi fare nulla. " : "Se l'hai già cambiata, continua a usare la tua. "}Il tasto vale ${oreLink} ore e si usa una volta. Dopo, usa «Password dimenticata?» nella pagina di accesso.</p>` : "";
  const subject = rimandato
    ? (emailCambiata ? "La tua email su InfermieriWeb è stata corretta ✅" : "Ti rimandiamo il benvenuto su InfermieriWeb")
    : (senzaPiva ? "Benvenuto su InfermieriWeb: il tuo profilo è attivo 🎉"
      : nPrestazioni > 0 ? "Benvenuto su InfermieriWeb: la tua scheda è pronta, manca solo l'orario 🎉"
      : "Benvenuto su InfermieriWeb: la tua agenda è pronta 🎉");
  const introRimandato = emailCambiata
    ? `<p>Abbiamo corretto la tua email. Da ora per entrare usi <strong>${email}</strong>. Qui sotto trovi di nuovo tutto quello che serve.</p>`
    : `<p>Ti rimandiamo il benvenuto. Per entrare usi <strong>${email}</strong>. Qui sotto trovi di nuovo tutto quello che serve.</p>`;
  if (senzaPiva) {
    return {
      subject,
      html: layout(`
        <h2 style="color: #0b3954; margin-top: 0;">Benvenuto nella rete, ${name}!</h2>
        ${rimandato ? introRimandato : "<p>La tua candidatura è stata approvata e il tuo profilo professionale è attivo.</p>"}
        <table style="width: 100%; font-size: 15px; margin: 14px 0; background: #f6f9f9; border-radius: 10px;">
          <tr><td style="padding: 10px 14px; color: #7b909b;">Accesso</td><td style="padding: 10px 0; font-weight: bold;">${SITE}/area-professionisti</td></tr>
          <tr><td style="padding: 10px 14px; color: #7b909b;">Email</td><td style="padding: 10px 0; font-weight: bold;">${email}</td></tr>
          ${rigaPassword}
        </table>${tastoPassword}
        <p><strong>Come funziona per te (senza partita IVA):</strong></p>
        <p style="margin: 4px 0;">📌 La tua registrazione è <strong>salvata</strong>. Finché non hai la partita IVA il tuo profilo NON compare nelle ricerche dei pazienti e non è prenotabile: è normale, la prestazione a domicilio richiede di operare come libero professionista.</p>
        ${nPrestazioni > 0 ? `<p style="margin: 4px 0;">💉 Le <strong>${nPrestazioni} prestazioni</strong> con i prezzi che hai scelto in candidatura sono già salvate nella tua scheda.</p>` : ""}
        <p style="margin: 4px 0;">📋 Intanto <strong>completa il profilo</strong>: entra con le tue credenziali${passwordTemporanea ? ", cambia la password temporanea" : ""}, carica la foto e scrivi due righe su di te — così quando ti attiviamo sei subito pronto.</p>
        <p style="margin: 4px 0;">🚀 <strong>Quando aprirai la partita IVA</strong>, aggiungila nella scheda Profilo del tuo pannello: ci avvisi e attiviamo la tua scheda pubblica, così i pazienti potranno prenotarti online a domicilio, con zero commissioni.</p>
        <p style="text-align: center; margin: 22px 0;">
          <a href="${SITE}/area-professionisti" style="background: #00897b; color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 999px; font-weight: bold;">Entra nel tuo profilo</a>
        </p>
      `),
    };
  }
  return {
    subject,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Benvenuto nella rete, ${name}!</h2>
      ${rimandato ? introRimandato : "<p>La tua candidatura è stata approvata: la tua scheda e la tua agenda sono pronte.</p>"}
      <table style="width: 100%; font-size: 15px; margin: 14px 0; background: #f6f9f9; border-radius: 10px;">
        <tr><td style="padding: 10px 14px; color: #7b909b;">Accesso</td><td style="padding: 10px 0; font-weight: bold;">${SITE}/area-professionisti</td></tr>
        <tr><td style="padding: 10px 14px; color: #7b909b;">Email</td><td style="padding: 10px 0; font-weight: bold;">${email}</td></tr>
        ${rigaPassword}
      </table>${tastoPassword}
      ${nPrestazioni > 0 ? `
      <p><strong>La tua scheda ha già ${nPrestazioni} prestazioni con i prezzi</strong> che hai scelto in candidatura: compare già nelle ricerche e sulla mappa della tua zona.</p>
      <p><strong>Per andare in campo manca solo l'orario settimanale (5 minuti):</strong></p>
      <p style="margin: 4px 0;">1️⃣ Entra con le tue credenziali${passwordTemporanea ? " e <strong>cambia subito la password temporanea</strong> (scheda Profilo)" : ""}</p>
      <p style="margin: 4px 0;">2️⃣ Apri la scheda <strong>Orari</strong> e segna i giorni e le ore in cui ricevi prenotazioni. Da quel momento i pazienti possono prenotarti.</p>
      <p style="margin: 10px 0 4px;">Poi, con calma: la <strong>foto</strong> e l'<strong>indirizzo</strong> (scheda Profilo), gli altri <strong>comuni che copri</strong> (scheda Zone), il <strong>prezzo di notte</strong> se lavori anche dopo le 22 (scheda Servizi).</p>
      <p style="margin: 10px 0 4px; color: #7b909b; font-size: 14px;">Finché gli orari non ci sono, la tua scheda dice "sta completando il profilo" e nessuno può prenotarti.</p>
      ` : `
      <p><strong>I tuoi primi passi (15 minuti in tutto):</strong></p>
      <p style="margin: 4px 0;">1️⃣ Entra con le tue credenziali${passwordTemporanea ? " e <strong>cambia subito la password temporanea</strong> (scheda Profilo)" : ""}</p>
      <p style="margin: 4px 0;">2️⃣ Carica la tua <strong>foto</strong> e il tuo <strong>indirizzo</strong> (il segnaposto sulla mappa si posiziona da solo)</p>
      <p style="margin: 4px 0;">3️⃣ Inserisci le tue <strong>prestazioni con i prezzi</strong> (scheda Servizi)</p>
      <p style="margin: 4px 0;">4️⃣ Imposta i tuoi <strong>orari settimanali</strong> (scheda Orari)</p>
      <p style="margin: 4px 0;">5️⃣ Aggiungi i <strong>comuni che copri a domicilio</strong> (scheda Zone): più comuni copri, più pazienti ti trovano</p>
      <p style="margin: 10px 0 4px; color: #7b909b; font-size: 14px;">Finché prestazioni e orari non sono inseriti, la tua scheda dice "sta completando il profilo" e non è prenotabile: bastano i passi 3 e 4 per andare in campo.</p>
      `}

      <div style="background: #f0fdfa; border: 1px solid #ccebe6; border-radius: 12px; padding: 16px 18px; margin: 18px 0;">
        <p style="margin: 0 0 4px; font-weight: bold; color: #0b3954; font-size: 16px;">📲 Porta l'agenda sul telefono, come una vera app (2 minuti)</p>
        <p style="margin: 0 0 12px; color: #46626e; font-size: 14px;">Così ogni nuova prenotazione ti arriva come una <strong>notifica sul telefono</strong>, senza dover controllare le email. Segui i passi del tuo telefono:</p>

        <p style="margin: 0 0 4px; font-weight: bold; color: #0b3954;">Se hai un iPhone:</p>
        <p style="margin: 2px 0;">1. Apri <strong>Safari</strong> (la bussola blu — proprio Safari, non altre app) e vai su <strong>infermieriweb.it/area-professionisti</strong></p>
        <p style="margin: 2px 0;">2. Tocca il tasto <strong>Condividi</strong>: è il <strong>quadratino con la freccia verso l'alto</strong>, in basso al centro dello schermo</p>
        <p style="margin: 2px 0;">3. Scorri l'elenco che appare e tocca <strong>"Aggiungi alla schermata Home"</strong>, poi <strong>"Aggiungi"</strong> in alto a destra</p>
        <p style="margin: 2px 0;">4. Chiudi Safari: sulla schermata Home ora c'è l'icona <strong>"IW Pro"</strong> — da oggi entri sempre da lì</p>

        <p style="margin: 12px 0 4px; font-weight: bold; color: #0b3954;">Se hai un Android (Samsung, Xiaomi, ecc.):</p>
        <p style="margin: 2px 0;">1. Apri <strong>Chrome</strong> e vai su <strong>infermieriweb.it/area-professionisti</strong></p>
        <p style="margin: 2px 0;">2. Tocca i <strong>tre puntini</strong> in alto a destra</p>
        <p style="margin: 2px 0;">3. Tocca <strong>"Aggiungi a schermata Home"</strong> e conferma con <strong>"Aggiungi"</strong></p>
        <p style="margin: 2px 0;">4. Sulla schermata Home trovi l'icona <strong>"IW Pro"</strong> — entra sempre da lì</p>

        <p style="margin: 12px 0 0; font-weight: bold; color: #0b3954;">Ultimo passo (importante):</p>
        <p style="margin: 2px 0;">Apri l'app dall'icona nuova, entra con le tue credenziali e nella scheda <strong>Agenda</strong> tocca <strong>"🔔 Attiva notifiche"</strong>, poi <strong>"Consenti"</strong> quando il telefono te lo chiede. Fatto: da adesso le prenotazioni ti "suonano" in tasca.</p>
        <p style="margin: 8px 0 0; color: #7b909b; font-size: 13px;">Su iPhone le notifiche funzionano SOLO se entri dall'icona sulla Home (non da Safari): per questo il passaggio sopra è importante.</p>
      </div>

      <div style="background: #fff8e6; border: 1px solid #f4dfa5; border-radius: 12px; padding: 16px 18px; margin: 18px 0;">
        <p style="margin: 0 0 4px; font-weight: bold; color: #0b3954; font-size: 16px;">⭐ Passo 7 — Fatti trovare su Google (5 minuti, vale oro)</p>
        <p style="margin: 0 0 10px; color: #46626e; font-size: 14px;">Se hai un <strong>profilo Google Business</strong> (quello con le recensioni che appare quando cercano il tuo nome su Google), collega la tua scheda:</p>
        <p style="margin: 2px 0;">1. Cerca il tuo nome su Google ed entra nel tuo profilo con "Modifica profilo"</p>
        <p style="margin: 2px 0;">2. Vai su <strong>Modifica profilo → Contatti → Sito web</strong></p>
        <p style="margin: 2px 0;">3. Incolla il link della tua scheda: <strong>${SITE}/p/${slug}</strong></p>
        <p style="margin: 10px 0 0; color: #46626e; font-size: 14px;">Da quel momento, chi ti cerca su Google trova il tasto per <strong>prenotarti online</strong>. Non hai un profilo Google Business? Crealo gratis su business.google.com: per un libero professionista è la vetrina più importante che esista.</p>
      </div>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${SITE}/area-professionisti" style="background: #00897b; color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 999px; font-weight: bold;">Entra nella tua agenda</a>
      </p>
      <p>La tua scheda pubblica: <a href="${SITE}/p/${slug}">${SITE}/p/${slug}</a> — condividila su WhatsApp, Google e i social: è tua, e le prenotazioni che porta sono tue al 100%. Zero commissioni.</p>
    `),
  };
}

// Promemoria «completa la scheda» (13/10/26): a chi, 3 o 10 giorni dopo l'approvazione,
// è ancora senza prestazioni e/o senza orari, quindi non prenotabile. Dice esattamente
// cosa manca e quanto ci vuole; un solo tasto; le risposte arrivano all'assistenza.
// All'infermiere «in rete» che ha aggiunto la P.IVA, quando l'admin l'ha verificata e ha
// attivato la scheda (21/10/26): da ora è pubblica e prenotabile.
export function emailSchedaAttivata({ name, slug }) {
  return {
    subject: "La tua scheda su InfermieriWeb è pubblica 🎉",
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Ci sei, ${name}!</h2>
      <p>Abbiamo verificato la tua partita IVA: da ora la tua scheda è <strong>pubblica</strong> e i pazienti della tua zona possono <strong>prenotarti online</strong>.</p>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${SITE}/p/${slug}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 14px 28px; border-radius: 999px; font-weight: bold;">Guarda la tua scheda</a>
      </p>
      <p>Controlla che prestazioni, prezzi, orari e zone siano giusti dal tuo pannello: <a href="${SITE}/area-professionisti" style="color: #00897b;">${SITE}/area-professionisti</a>.</p>
      <p style="color: #7b909b; font-size: 13px;">Ti ricordiamo che per lavorare in libera professione serve un'assicurazione di responsabilità civile professionale valida, come hai dichiarato iscrivendoti.</p>
    `),
  };
}

export function emailCompletaProfilo({ name, mancaPrestazioni = false, mancaOrari = false, soglia = 3 }) {
  const nome = String(name || "").trim().split(" ")[0] || "";
  const minuti = (mancaPrestazioni ? 3 : 0) + (mancaOrari ? 5 : 0);
  const subject = soglia >= 10
    ? "I pazienti della tua zona non possono ancora prenotarti"
    : "La tua scheda su InfermieriWeb non è ancora prenotabile: manca poco";
  return {
    subject,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Ciao${nome ? " " + nome : ""}, manca poco 👋</h2>
      <p>Sei nella rete da ${soglia >= 10 ? "più di dieci giorni" : "tre giorni"}, ma la tua scheda <strong>non è ancora prenotabile</strong>: i pazienti della tua zona non possono fissare un appuntamento con te. Ecco cosa manca:</p>
      <ul style="padding-left: 22px; margin: 10px 0;">
        ${mancaPrestazioni ? `<li style="margin: 6px 0;"><strong>Le prestazioni con i prezzi</strong> (scheda Servizi, 3 minuti). Senza almeno una prestazione a domicilio la scheda non compare nelle ricerche né sulla mappa.</li>` : ""}
        ${mancaOrari ? `<li style="margin: 6px 0;"><strong>L'orario settimanale</strong> (scheda Orari, 5 minuti). Senza orari nessuno può prenotarti.</li>` : ""}
      </ul>
      <p>In tutto ci vogliono <strong>${minuti} minuti</strong>, anche dal telefono.</p>
      <p style="text-align: center; margin: 24px 0;">
        <a href="${SITE}/area-professionisti" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 34px; border-radius: 999px; font-weight: bold; font-size: 16px;">Entra nel pannello</a>
      </p>
      <p style="color: #46626e; font-size: 14px;">Hai bisogno di una mano? Scrivi a <a href="mailto:${ASSISTENZA_EMAIL}" style="color: #00897b;">${ASSISTENZA_EMAIL}</a>: rispondiamo noi.</p>
    `, PIEDE_COMUNICAZIONE),
  };
}

export function emailRecuperoPasswordProfessionista({ name, resetLink }) {
  return {
    subject: "Reimposta la tua password — InfermieriWeb",
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Reimposta la password</h2>
      <p>Ciao ${name || ""},</p>
      <p>abbiamo ricevuto la richiesta di reimpostare la password del tuo accesso professionista.
      Premi il tasto qui sotto <strong>entro 60 minuti</strong> e scegli la nuova password:</p>
      <p style="text-align: center; margin: 24px 0;">
        <a href="${resetLink}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 34px; border-radius: 999px; font-weight: bold; font-size: 16px;">Scegli la nuova password</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">Se non hai richiesto tu il reset, ignora questa email: la tua password attuale resta valida.</p>
    `),
  };
}

// All'infermiere, qualche ora dopo l'appuntamento (14/10/26): dice lui com'è andata.
// Finché non risponde la prestazione resta «da segnare» e al paziente non parte l'invito
// alla recensione. Il link apre una pagina con due tasti (nessun clic automatico conta).
// Con promemoria = true è il secondo e ultimo avviso, 3 giorni dopo il primo.
export function emailEsitoProfessionista({ booking, service, link, promemoria = false }) {
  return {
    subject: `${promemoria ? "Promemoria: " : ""}Com'è andata? ${service.name} con ${booking.name} — ${dataEstesa(booking.start)}`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">${promemoria ? "Ti manca solo un tocco 📝" : "Com'è andato l'appuntamento? 📝"}</h2>
      ${promemoria ? `<p>Qualche giorno fa ti abbiamo chiesto com'è andato questo appuntamento, ma non risulta ancora segnato. È l'ultimo promemoria che ti mandiamo.</p>` : ""}
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Quando</td><td style="font-weight: bold; text-transform: capitalize;">${dataEstesa(booking.start)}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Paziente</td><td style="font-weight: bold;">${booking.name}</td></tr>
      </table>
      <p>Dicci se la prestazione è stata fatta: ci vogliono due secondi. Solo dopo la tua conferma
      il paziente riceve l'invito a lasciarti una recensione.</p>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${link}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 32px; border-radius: 999px; font-weight: bold; font-size: 16px;">Segna com'è andata</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">Puoi farlo anche dalla tua agenda, nella sezione Agenda del pannello.</p>
    `),
  };
}

export function emailRichiestaRecensione({ booking, professional, service, reviewUrl }) {
  return {
    subject: `Com'è andata con ${professional.name}? Lascia una recensione`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Com'è andata? ⭐</h2>
      <p>Ciao ${booking.name},</p>
      <p>la tua prestazione (<strong>${service.name}</strong> con <strong>${professional.name}</strong>) risulta completata.
      La tua opinione aiuta altre famiglie a scegliere con fiducia — e richiede meno di un minuto.</p>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${reviewUrl}" style="background: #f5a623; color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 999px; font-weight: bold;">Lascia la tua recensione</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">Solo chi ha davvero prenotato può recensire: per questo le recensioni su InfermieriWeb sono verificate.</p>
    `),
  };
}

// Al paziente: l'infermiere non ha confermato (motivo 'non-risposta') oppure ha annullato
// ('annullata'). Il link apre /cambia-infermiere con chi copre il suo comune.
export function emailCambiaInfermiere({ booking, professional, service, link, motivo, quante }) {
  const annullata = motivo === "annullata";
  const dove = booking.city ? ` a ${booking.city}` : "";
  return {
    subject: annullata
      ? `Il tuo appuntamento è stato annullato: scegli un altro infermiere — ${service.name}`
      : `${professional.name} non ha ancora confermato: vuoi scegliere un altro infermiere?`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">${annullata ? "Scegli un altro infermiere" : `${professional.name} non ha ancora confermato`}</h2>
      <p>Ciao ${booking.name},</p>
      ${annullata
        ? `<p>ci dispiace: <strong>${professional.name}</strong> ha dovuto annullare l'appuntamento di
           <strong style="text-transform: capitalize;">${dataEstesa(booking.start)}</strong> (${service.name}).</p>`
        : `<p><strong>${professional.name}</strong> non ha ancora confermato di venire da te per
           <strong>${service.name}</strong> il <strong style="text-transform: capitalize;">${dataEstesa(booking.start)}</strong>.</p>
           <p><strong>La tua prenotazione è ancora valida.</strong> Se preferisci,
           puoi scegliere un altro infermiere${dove} che fa la stessa prestazione.</p>`}
      ${quante > 0
        ? `<p>${quante === 1 ? "C'è un altro infermiere" : `Ci sono ${quante} altri infermieri`}${dove} che ${quante === 1 ? "fa" : "fanno"} <strong>${service.name}</strong>.
           Guarda gli orari e scegli: non costa nulla e ci vuole un minuto.</p>
           <p style="text-align: center; margin: 24px 0;">
             <a href="${link}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 32px; border-radius: 999px; font-weight: bold; font-size: 16px;">Scegli un altro infermiere</a>
           </p>`
        : `<p>In questo momento nessun altro infermiere della rete copre${dove || " la tua zona"} per questa prestazione.
           Puoi controllare qui se qualcuno si aggiunge:</p>
           <p style="text-align: center; margin: 24px 0;">
             <a href="${link}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 15px 32px; border-radius: 999px; font-weight: bold; font-size: 16px;">Vedi chi è disponibile</a>
           </p>`}
      ${annullata
        ? ""
        : `<p style="color: #46626e;">Se invece vuoi aspettare ${professional.name}, non devi fare nulla.
           Se poi scegli un altro infermiere, la vecchia prenotazione si annulla da sola e avvisiamo noi ${professional.name}.</p>`}
    `),
  };
}

// ── Terapia lunga (20/12/26, lib/serie.js) ───────────────────────────────────────────
// Più appuntamenti con lo stesso infermiere, mandati insieme: UNA email per volta con
// l'elenco, e per ogni appuntamento il suo link (disdetta per il paziente, «Confermo che
// ci sarò» per l'infermiere: li conferma uno per uno).
const righeDate = (voci, colonna = () => "") => `
      <table style="width: 100%; font-size: 15px; margin: 10px 0 14px; border-collapse: collapse;">
        ${voci.map((v, i) => `<tr style="border-top: 1px solid #e3ecec;">
          <td style="padding: 8px 6px 8px 0; color: #7b909b; width: 28px;">${i + 1}.</td>
          <td style="padding: 8px 0; font-weight: bold; text-transform: capitalize;">${dataEstesa(v.start)}</td>
          ${colonna(v) ? `<td style="padding: 8px 0; text-align: right; white-space: nowrap;">${colonna(v)}</td>` : ""}
        </tr>`).join("")}
      </table>`;

export function emailConvalidaSerie({ booking, professional, service, starts, confermaLink }) {
  return {
    subject: `Convalida i tuoi ${starts.length} appuntamenti entro 60 minuti — ${service.name}`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Un ultimo passo: convalida gli appuntamenti ⏳</h2>
      <p>Ciao ${booking.name},</p>
      <p>abbiamo riservato per te <strong>${starts.length} appuntamenti</strong> per
      <strong>${service.name}</strong> con <strong>${professional.name}</strong>:</p>
      ${righeDate(starts.map((start) => ({ start })))}
      <p><strong>Per renderli definitivi premi il tasto qui sotto entro 60 minuti</strong>:
      un tocco solo li convalida tutti. Dopo i 60 minuti gli orari tornano disponibili per gli altri pazienti.</p>
      <p style="text-align: center; margin: 26px 0;">
        <a href="${confermaLink}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 17px 38px; border-radius: 999px; font-weight: bold; font-size: 17px;">✓ Convalida gli appuntamenti</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">Questo passaggio ci serve per verificare che la tua email sia
      corretta e proteggere l'agenda dei professionisti dalle prenotazioni false. Se non hai richiesto tu
      questi appuntamenti, ignora questa email: si annulleranno da soli.</p>
    `),
  };
}

export function emailConfermaSerie({ booking, professional, service, appuntamenti, areaLink }) {
  const bottone = (v) => `<a href="${SITE}/prenotazione?token=${v.cancelToken}" style="color: #00897b; font-weight: bold; font-size: 14px;">Gestisci o disdici</a>`;
  return {
    subject: `${appuntamenti.length} appuntamenti confermati: ${service.name} con ${professional.name}`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Appuntamenti confermati ✅</h2>
      <p>Ciao ${booking.name},</p>
      <p>i tuoi <strong>${appuntamenti.length} appuntamenti</strong> sono registrati e il professionista è stato avvisato.</p>
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Professionista</td><td style="font-weight: bold;">${professional.name}</td></tr>
        ${booking.address ? `<tr><td style="padding: 5px 0; color: #7b909b;">Dove</td><td style="font-weight: bold;">${booking.address}${booking.city ? ", " + booking.city : ""}</td></tr>` : ""}
      </table>
      <p style="margin-bottom: 0;"><strong>Le date:</strong></p>
      ${righeDate(appuntamenti, bottone)}
      <p>Ogni appuntamento si gestisce da solo: se uno non ti serve più, disdici solo quello (è gratuito)
      e gli altri restano validi.</p>
      <p style="color: #7b909b; font-size: 13px;">La disdetta online è possibile fino a ${professional.cancel_hours || 4} ore prima di ogni appuntamento. Per qualsiasi necessità puoi rispondere a questa email: arriverà direttamente al professionista.</p>
      ${areaLink ? `
      <div style="margin-top: 22px; padding: 16px 18px; background: #f0fdfa; border-radius: 12px;">
        <p style="margin: 0 0 10px; font-weight: bold; color: #0b3954;">Vuoi ritrovare i tuoi appuntamenti quando vuoi?</p>
        <p style="margin: 0 0 12px; font-size: 14px;">Con il tuo link personale li vedi tutti in un posto solo. Senza password: basta la tua email.</p>
        <p style="margin: 0;"><a href="${areaLink}" style="color: #00897b; font-weight: bold;">Apri "Le mie prenotazioni" →</a></p>
      </div>` : ""}
    `),
  };
}

export function emailNotificaSerie({ booking, service, appuntamenti }) {
  const bottone = (v) => `<a href="${v.accettaLink}" style="display: inline-block; background: #00897b; color: #fff; text-decoration: none; padding: 8px 14px; border-radius: 999px; font-weight: bold; font-size: 13px;">✓ Ci sarò</a>`;
  return {
    subject: `Nuova terapia: ${appuntamenti.length} appuntamenti — ${service.name}`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">Hai ${appuntamenti.length} nuovi appuntamenti 📅</h2>
      <p>Lo stesso paziente ha prenotato una terapia con più appuntamenti.</p>
      <table style="width: 100%; font-size: 15px; margin: 14px 0;">
        <tr><td style="padding: 5px 0; color: #7b909b;">Prestazione</td><td style="font-weight: bold;">${service.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Paziente</td><td style="font-weight: bold;">${booking.name}</td></tr>
        <tr><td style="padding: 5px 0; color: #7b909b;">Telefono</td><td style="font-weight: bold;">${booking.phone}</td></tr>
        ${booking.email ? `<tr><td style="padding: 5px 0; color: #7b909b;">Email</td><td style="font-weight: bold;">${booking.email}</td></tr>` : ""}
        ${booking.address ? `<tr><td style="padding: 5px 0; color: #7b909b;">Indirizzo</td><td style="font-weight: bold;">${booking.address}${booking.city ? ", " + booking.city : ""}</td></tr>` : ""}
      </table>
      <div style="background: #f0fdfa; border: 1px solid #ccebe6; border-radius: 12px; padding: 16px 18px; margin: 18px 0;">
        <p style="margin: 0 0 6px; font-weight: bold; color: #0b3954; font-size: 16px;">Ci sarai? Conferma un appuntamento alla volta.</p>
        <p style="margin: 0 0 4px; font-size: 14px; color: #46626e;">Premi «Ci sarò» accanto a ogni data in cui ci sei.
        Per le date che non confermi entro 24 ore proponiamo al paziente di scegliere un altro infermiere.
        Ogni appuntamento resta tuo finché il paziente non sceglie un altro infermiere.</p>
        ${righeDate(appuntamenti, bottone)}
      </div>
      <p style="text-align: center; margin: 22px 0;">
        <a href="${SITE}/area-professionisti" style="background: #0b3954; color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 999px; font-weight: bold;">Apri la tua agenda</a>
      </p>
      <p style="color: #7b909b; font-size: 13px;">Rispondendo a questa email scrivi direttamente al paziente.</p>
    `),
  };
}

// Scelta C2 a: l'infermiere non ha confermato alcuni appuntamenti della terapia → UNA email
// con l'elenco, e per ogni data il suo link per scegliere un altro infermiere.
export function emailCambiaSerie({ booking, professional, service, appuntamenti, quante }) {
  const dove = booking.city ? ` a ${booking.city}` : "";
  const n = appuntamenti.length;
  const bottone = (v) => `<a href="${v.link}" style="color: #00897b; font-weight: bold; font-size: 14px;">${quante > 0 ? "Scegli un altro infermiere" : "Vedi chi è disponibile"}</a>`;
  return {
    subject: `${professional.name} non ha ancora confermato ${n === 1 ? "un appuntamento" : `${n} appuntamenti`}: vuoi scegliere un altro infermiere?`,
    html: layout(`
      <h2 style="color: #0b3954; margin-top: 0;">${professional.name} non ha ancora confermato</h2>
      <p>Ciao ${booking.name},</p>
      <p><strong>${professional.name}</strong> non ha ancora confermato di venire da te per
      <strong>${service.name}</strong> ${n === 1 ? "in questa data" : `in queste ${n} date`}:</p>
      ${righeDate(appuntamenti, bottone)}
      <p><strong>${n === 1 ? "L'appuntamento è ancora valido" : "Gli appuntamenti sono ancora validi"}.</strong>
      ${quante > 0
        ? `Se preferisci, per ogni data puoi scegliere un altro infermiere${dove} che fa la stessa prestazione
           (${quante === 1 ? "ce n'è un altro" : `ce ne sono ${quante}`}): non costa nulla e ci vuole un minuto.`
        : `In questo momento nessun altro infermiere della rete copre${dove || " la tua zona"} per questa prestazione:
           dal link puoi controllare se qualcuno si aggiunge.`}</p>
      <p style="color: #46626e;">Se invece vuoi aspettare ${professional.name}, non devi fare nulla.
      Se per una data scegli un altro infermiere, quell'appuntamento vecchio si annulla da solo e avvisiamo noi ${professional.name}.
      Gli altri appuntamenti restano come sono.</p>
    `),
  };
}
