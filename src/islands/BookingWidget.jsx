import React, { useEffect, useMemo, useRef, useState } from "react";
import { stessoComune } from "../lib/ricerca.js";
import { euro, notteDaMostrare } from "../lib/prezzi.js";
import { leggiRicordo, salvaRicordo } from "../lib/ricordo.js";
import { MAX_SERIE, GIORNI_SERIE, siAccavalla } from "../lib/serie-regole.js";

const GIORNI = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

function prossimiGiorni(n = 14) {
  const out = [];
  const oggi = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() + i);
    out.push({
      iso: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      giorno: GIORNI[(d.getDay() + 6) % 7],
      numero: d.getDate(),
      mese: MESI[d.getMonth()],
    });
  }
  return out;
}

// Le consulenze per colleghi (chiavi "consulenza-*") si svolgono online o per
// telefono: niente indirizzo, niente "per un familiare", testi da collega a collega.
const eConsulenza = (s) => String(s?.catalog_key || "").startsWith("consulenza-");

// «Questo infermiere non ha posti liberi: ecco chi altro c'è» (proposta di Eduard, 20/12/26).
// Compare solo quando nei 14 giorni del calendario non c'è NESSUN orario per la prestazione
// scelta. Propone solo chi copre esattamente il comune del paziente e fa la stessa
// prestazione, con un orario libero vero (api/alternative.js → lib/cambio.js).
function AltriInfermieri({ professionalId, servizio, consulenza, zone, comuneIniziale, nome }) {
  const [comune, setComune] = useState(comuneIniziale);
  // la risposta porta con sé la richiesta a cui risponde: se non è quella attuale, si sta caricando
  const richiesta = consulenza || comune ? `${professionalId}|${servizio}|${consulenza ? "" : comune}` : "";
  const [risposta, setRisposta] = useState({ richiesta: "", lista: null, errore: "" });
  const pronta = richiesta && risposta.richiesta === richiesta;
  const stato = { caricamento: Boolean(richiesta) && !pronta, lista: pronta ? risposta.lista : null, errore: pronta ? risposta.errore : "" };

  useEffect(() => {
    if (!richiesta) return;
    let attivo = true;
    const qs = new URLSearchParams({ professional_id: String(professionalId), service_id: String(servizio) });
    if (!consulenza) qs.set("comune", comune);
    fetch(`/api/alternative?${qs}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => attivo && setRisposta({ richiesta, lista: ok ? d.alternative || [] : [], errore: ok ? "" : d.error || "Errore" }))
      .catch(() => attivo && setRisposta({ richiesta, lista: [], errore: "Non riesco a cercare adesso: riprova fra poco." }));
    return () => { attivo = false; };
  }, [richiesta, professionalId, servizio, consulenza, comune]);

  return (
    <div className="pf-altri" id="bw-altri">
      <strong>{nome ? `${nome} non ha orari liberi` : "Nessun orario libero"} per questa prestazione nei prossimi 14 giorni.</strong>
      {!consulenza && zone.length > 1 && (
        <>
          <label htmlFor="bw-altri-comune">In quale comune ti serve? Ti mostriamo chi altro ci viene.</label>
          <select id="bw-altri-comune" value={comune} onChange={(e) => { setComune(e.target.value); if (e.target.value) salvaRicordo({ comune: e.target.value }); }}>
            <option value="">Scegli il comune…</option>
            {zone.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </>
      )}
      {stato.caricamento && <p className="pf-note">Cerco altri infermieri con posti liberi…</p>}
      {stato.errore && <p className="pf-errore">{stato.errore}</p>}
      {stato.lista && !stato.caricamento && (
        stato.lista.length === 0 ? (
          <p className="pf-note">
            {consulenza
              ? "Al momento nessun altro consulente ha orari liberi per questa consulenza."
              : `Al momento nessun altro infermiere che viene a ${comune} ha orari liberi per questa prestazione.`}
            {" "}Riprova fra qualche giorno: gli infermieri aprono spesso nuovi orari.
          </p>
        ) : (
          <>
            <p className="pf-note" style={{ margin: "6px 0 8px" }}>
              {consulenza ? "Altri consulenti con orari liberi:" : `Altri infermieri che vengono a ${comune} e hanno orari liberi:`}
            </p>
            <ul className="pf-altri-lista">
              {stato.lista.map((a) => (
                <li key={a.slug}>
                  <img src={a.photo_url || "/avatar-infermiere.svg"} alt="" width="44" height="44" loading="lazy" />
                  <div>
                    <a className="nome" href={`/p/${encodeURIComponent(a.slug)}?servizio=${a.service_id}#prenota`}>{a.name}</a>
                    <div className="quando"><span className="pf-dot"></span> Prossima disponibilità: <strong>{a.prossima}</strong></div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </div>
  );
}

export default function BookingWidget({ professionalId, services, servizioIniziale, zone = [], cambio = "", nomeProfessionista = "" }) {
  // Comune e prestazione cercati prima in questa visita (lib/ricordo.js, solo nel browser).
  // Il comune vale solo se è fra le zone di QUESTO infermiere; la prestazione solo se la fa.
  // Si legge DOPO l'idratazione: la scheda arriva già disegnata dal server, che il
  // ricordo non lo conosce (leggerlo prima lascerebbe la pagina disallineata).
  const [ricordo, setRicordo] = useState({});
  const comuneRicordato = ricordo.comune ? zone.find((z) => stessoComune(z, ricordo.comune)) || "" : "";
  // il prezzo dipende dallo slot: di notte (22-07) vale la maggiorazione del professionista
  const prezzoSlot = (sv, sl) => (sl?.notte && sl?.price_cents ? sl.price_cents : sv?.price_cents);
  // 🌙 e «tariffa notturna» solo se di notte il prezzo è davvero diverso (lib/prezzi.js)
  const tariffaNotturna = (sv, sl) => Boolean(sl?.notte && notteDaMostrare(sv?.price_cents, sl?.price_cents));
  // Terapia lunga (20/12/26, lib/serie-regole.js): con «Più appuntamenti» il paziente tocca
  // gli orari uno per uno (fino a 20) nelle prossime 4 settimane e li manda tutti insieme.
  const [terapia, setTerapia] = useState(false);
  const [scelti, setScelti] = useState([]); // slot scelti, in ordine di data
  const [avvisoScelta, setAvvisoScelta] = useState("");
  const tuttiGiorni = useMemo(() => prossimiGiorni(GIORNI_SERIE), []);
  const giorni = useMemo(() => (terapia ? tuttiGiorni : tuttiGiorni.slice(0, 14)), [terapia, tuttiGiorni]);
  // Nessuna prestazione preselezionata: un utente frettoloso confermerebbe
  // l'esame sbagliato (es. ECG da 50€ invece della medicazione che gli serve)
  // Eccezione: la prestazione che il paziente ha GIÀ scelto (dal link ?servizio= o
  // cercandola in questa visita) si ritrova scelta.
  const [servizio, setServizio] = useState(
    () => (servizioIniziale && services.some((s) => s.id === servizioIniziale) ? servizioIniziale : 0)
  );
  const [giorno, setGiorno] = useState(giorni[0].iso);
  const [giorniPieni, setGiorniPieni] = useState({});
  const [cercoPrimoLibero, setCercoPrimoLibero] = useState(true);
  const [slots, setSlots] = useState([]);
  const [slot, setSlot] = useState(null);
  const [caricamento, setCaricamento] = useState(false);
  const [dati, setDati] = useState({ name: "", phone: "", email: "", address: "", city: "", privacy: false, salute: false });
  useEffect(() => {
    const r = leggiRicordo();
    const comune = r.comune ? zone.find((z) => stessoComune(z, r.comune)) || "" : "";
    const daRicordo = r.prestazione && services.find((s) => s.catalog_key === r.prestazione);
    // dato esterno (sessionStorage), letto una volta dopo l'idratazione
    setRicordo(r);
    if (comune) setDati((d) => (d.city ? d : { ...d, city: comune }));
    if (daRicordo) setServizio((attuale) => attuale || daRicordo.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [perAltri, setPerAltri] = useState(false);
  const [paziente, setPaziente] = useState("");
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState("");
  const [fatto, setFatto] = useState(null);
  // «Ti abbiamo scritto a …: è giusta?» (22/10/26): correzione dell'email e nuovo invio
  const [correggo, setCorreggo] = useState(null); // null | { email, invio, errore, rimandata }
  // Dopo l'invio il modulo si accorcia: sul telefono la pagina restava in fondo e il paziente
  // non vedeva «Ti abbiamo scritto a…». Portiamo in vista il riquadro (22/10/26).
  const fattoRef = useRef(null);
  useEffect(() => { if (fatto) fattoRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [fatto]);

  useEffect(() => {
    if (!servizio || !giorno) return;
    setCaricamento(true);
    setSlot(null);
    fetch(`/api/slots?professional_id=${professionalId}&service_id=${servizio}&date=${giorno}`)
      .then((r) => r.json())
      .then((d) => {
        setSlots(d.slots || []);
        setGiorniPieni((g) => ({ ...g, [giorno]: (d.slots || []).length === 0 }));
      })
      .catch(() => setSlots([]))
      .finally(() => setCaricamento(false));
  }, [professionalId, servizio, giorno]);

  // Il paziente non deve MAI atterrare su "nessun orario": si apre sul primo giorno utile
  // (di sera "oggi" è quasi sempre pieno e sembrerebbe un professionista senza disponibilità)
  useEffect(() => {
    if (!servizio) return;
    let attivo = true;
    setCercoPrimoLibero(true);
    // i giorni pieni valgono per UNA prestazione: cambiandola si ricontrollano da capo
    setGiorniPieni({});
    (async () => {
      for (const g of tuttiGiorni.slice(0, 14)) {
        if (!attivo) return;
        try {
          const r = await fetch(`/api/slots?professional_id=${professionalId}&service_id=${servizio}&date=${g.iso}`);
          const d = await r.json();
          if (!attivo) return;
          setGiorniPieni((prec) => ({ ...prec, [g.iso]: (d.slots || []).length === 0 }));
          if ((d.slots || []).length > 0) {
            setGiorno(g.iso);
            setSlots(d.slots);
            break;
          }
        } catch { /* si prosegue col giorno dopo */ }
      }
      if (attivo) setCercoPrimoLibero(false);
    })();
    return () => { attivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [professionalId, servizio]);

  const servizioSel = services.find((s) => s.id === Number(servizio));
  const consulenza = eConsulenza(servizioSel);
  // nessun orario in tutti i 14 giorni del calendario per questa prestazione
  const agendaPiena = servizio > 0 && !cercoPrimoLibero && tuttiGiorni.slice(0, 14).every((g) => giorniPieni[g.iso] === true);
  const terapiaPossibile = servizio > 0 && !consulenza && !cambio;
  const inTerapia = terapia && terapiaPossibile;
  // il modulo coi dati si apre con un orario scelto, o con almeno 2 appuntamenti della terapia
  const pronto = inTerapia ? scelti.length >= 2 : Boolean(slot);
  const giorniScelti = useMemo(() => new Set(scelti.map((s) => s.giorno)), [scelti]);
  const quandoBreve = (iso) => {
    const t = new Date(iso).toLocaleString("it-IT", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return t.charAt(0).toUpperCase() + t.slice(1);
  };

  const cambiaModo = (si) => {
    setTerapia(si);
    setScelti([]);
    setSlot(null);
    setAvvisoScelta("");
    setErrore("");
  };
  const tocca = (s) => {
    setAvvisoScelta("");
    if (!inTerapia) return setSlot(s);
    if (scelti.some((x) => x.start === s.start)) return setScelti(scelti.filter((x) => x.start !== s.start));
    if (scelti.length >= MAX_SERIE) return setAvvisoScelta(`Hai già scelto ${MAX_SERIE} appuntamenti: è il massimo per una volta.`);
    if (siAccavalla(scelti, s.start, servizioSel?.duration_min || 30)) return setAvvisoScelta("Questo orario si accavalla con un appuntamento già scelto: scegline un altro.");
    setScelti([...scelti, { ...s, giorno }].sort((a, b) => a.start.localeCompare(b.start)));
  };

  // Testi delle spunte: vengono mandati al server e conservati con la prenotazione come
  // prova di COSA ha accettato il paziente (art. 7.1 GDPR). Le label qui sotto usano
  // queste stesse costanti, così il testo salvato è sempre quello mostrato.
  // 12/11/26: DUE spunte separate. La prima è la presa visione dell'informativa (i dati
  // di contatto si trattano per eseguire il servizio, art. 6.1.b: non serve un consenso).
  // La seconda è il consenso ESPLICITO sul dato che rivela la salute (art. 9.2.a), che
  // deve essere specifico e distinto. Chi prenota per un familiare dichiara di poterlo fare.
  const TESTO_INFORMATIVA = consulenza
    ? "Ho letto l'informativa privacy: i miei dati servono a gestire l'appuntamento e vengono trasmessi al consulente scelto."
    : "Ho letto l'informativa privacy: i dati servono a gestire l'appuntamento e vengono trasmessi al professionista scelto.";
  const TESTO_SALUTE = perAltri
    ? "La prestazione scelta può rivelare un'esigenza di salute del paziente: do il consenso esplicito a trattare questo dato per organizzare l'appuntamento. Dichiaro di prenotare per suo conto, con il suo accordo o come suo rappresentante legale, e di avergli fatto conoscere l'informativa privacy."
    : "La prestazione scelta può rivelare una mia esigenza di salute: do il consenso esplicito a trattare questo dato per organizzare l'appuntamento.";
  const testoConsenso = consulenza ? TESTO_INFORMATIVA : `${TESTO_INFORMATIVA} — ${TESTO_SALUTE}`;

  const prenota = async (e) => {
    e.preventDefault();
    setErrore("");
    if (inTerapia ? scelti.length < 2 : !slot) return setErrore(inTerapia ? "Scegli almeno 2 appuntamenti" : "Scegli un orario");
    if (!dati.privacy) return setErrore("Conferma di aver letto l'informativa privacy: spunta la casella.");
    if (!consulenza && !dati.salute) return setErrore("Serve il tuo consenso esplicito sul dato di salute: spunta la seconda casella.");
    setInvio(true);
    try {
      const r = await fetch("/api/prenota", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          professional_id: professionalId, service_id: servizio, ...dati,
          ...(inTerapia ? { starts: scelti.map((s) => s.start) } : { start: slot.start }),
          consent_text: testoConsenso,
          cambio: cambio || undefined,
          name: !consulenza && perAltri && paziente.trim() ? `${paziente.trim()} (prenotato da ${dati.name})` : dati.name,
          address: consulenza ? "" : dati.address,
          city: consulenza ? "" : dati.city,
        }),
      });
      const d = await r.json();
      // terapia: l'orario preso nel frattempo da un altro esce dall'elenco, gli altri restano
      if (!r.ok && d.occupato) setScelti((lista) => lista.filter((x) => new Date(x.start).getTime() !== new Date(d.occupato).getTime()));
      if (!r.ok) throw new Error(d.error || "Errore imprevisto");
      // Conversione: la misura che conta (GA4)
      if (typeof window !== "undefined" && typeof window.gtag === "function") {
        // 12/11/26 (privacy): a Google va SOLO il fatto che una prenotazione è avvenuta.
        // Niente nome della prestazione (rivela un'esigenza di salute, art. 9 GDPR) e
        // niente infermiere. 17/10/26 (DAC7): nessun importo, nemmeno quello del listino.
        window.gtag("event", "prenotazione_completata");
      }
      setFatto(d);
    } catch (err) {
      setErrore(err.message);
      // lo slot potrebbe non essere più libero: ricarico
      fetch(`/api/slots?professional_id=${professionalId}&service_id=${servizio}&date=${giorno}`)
        .then((r) => r.json()).then((d) => setSlots(d.slots || []));
    } finally {
      setInvio(false);
    }
  };

  if (fatto) {
    const quando = new Date(fatto.start).toLocaleString("it-IT", {
      timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
    });
    return (
      <div className="pf-successo" ref={fattoRef} style={{ scrollMarginTop: 96 }}>
        <strong>{fatto.starts ? `Quasi fatto! Ti abbiamo riservato ${fatto.starts.length} appuntamenti ⏳` : "Quasi fatto! Ti abbiamo riservato l'orario ⏳"}</strong>
        <p style={{ margin: "8px 0" }}>
          {fatto.service} con {fatto.professional}<br />
          {!fatto.starts && <strong>{quando}</strong>}
        </p>
        {fatto.starts && (
          <ol className="pf-serie-fatta" id="bw-serie-fatta">
            {fatto.starts.map((st) => <li key={st}>{quandoBreve(st)}</li>)}
          </ol>
        )}
        <div style={{ background: "#fff", border: "2px solid #0e7c6b", borderRadius: 12, padding: "12px 14px", margin: "12px 0", color: "#10222e" }}>
          <div style={{ fontSize: 15 }}>{correggo?.rimandata ? "Ti abbiamo riscritto a:" : "Ti abbiamo scritto a:"}</div>
          <div style={{ fontSize: 20, fontWeight: 800, overflowWrap: "anywhere", margin: "2px 0 6px" }} id="bw-email-scritta">{fatto.email}</div>
          {fatto.avviso_email && <div style={{ color: "#9a3412", fontSize: 15, margin: "0 0 6px" }}>⚠️ {fatto.avviso_email.replace("Controlla con la persona prima di confermare.", "Controlla bene.")}</div>}
          {!correggo ? (
            <>
              <div style={{ fontSize: 16 }}><strong>È giusta?</strong> Se c'è un errore la mail non ti arriva e la prenotazione non parte.</div>
              <button type="button" className="pf-btn secondario compatto" style={{ marginTop: 8 }} id="bw-correggi" onClick={() => setCorreggo({ email: fatto.email, invio: false, errore: "" })}>✏️ Correggi e rimanda</button>
            </>
          ) : correggo.rimandata ? (
            <div style={{ fontSize: 16 }}>✅ Mail rimandata. <button type="button" className="pf-link" style={{ background: "none", border: 0, padding: 0, color: "#0e7c6b", textDecoration: "underline", cursor: "pointer", font: "inherit" }} onClick={() => setCorreggo({ email: fatto.email, invio: false, errore: "" })}>Correggi ancora</button></div>
          ) : (
            <form onSubmit={async (e) => {
              e.preventDefault();
              setCorreggo({ ...correggo, invio: true, errore: "" });
              try {
                const r = await fetch("/api/prenota-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: fatto.correggi, email: correggo.email }) });
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || "Errore imprevisto");
                setFatto({ ...fatto, email: d.email, avviso_email: d.avviso_email });
                setCorreggo({ email: d.email, invio: false, errore: "", rimandata: true });
              } catch (err) {
                setCorreggo((c) => ({ ...c, invio: false, errore: err.message }));
              }
            }}>
              <label htmlFor="bw-email-nuova" style={{ fontSize: 15 }}>La tua email giusta</label>
              <input id="bw-email-nuova" type="email" required autoComplete="email" value={correggo.email} onChange={(e) => setCorreggo({ ...correggo, email: e.target.value, errore: "" })} />
              {correggo.errore && <div className="pf-errore" style={{ margin: "6px 0" }}>{correggo.errore}</div>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <button className="pf-btn compatto" disabled={correggo.invio} id="bw-rimanda">{correggo.invio ? "Invio…" : "Rimanda la mail"}</button>
                <button type="button" className="pf-btn secondario compatto" onClick={() => setCorreggo(null)}>Annulla</button>
              </div>
            </form>
          )}
        </div>
        <p style={{ margin: "8px 0", fontSize: 17 }}>
          Ora apri l'email che ti abbiamo appena inviato e premi
          {" "}<strong>{fatto.starts ? '"Convalida gli appuntamenti"' : '"Convalida la prenotazione"'} entro 60 minuti</strong> (controlla anche lo spam):
          {fatto.starts
            ? " un tocco solo li rende tutti definitivi e avvisa il professionista. Senza convalida, gli orari tornano disponibili da soli."
            : " è quel click che la rende definitiva e avvisa il professionista. Senza convalida, l'orario torna disponibile da solo."}
        </p>
        
        <p style={{ margin: "8px 0", fontSize: 16 }}>
          {consulenza
            ? "Dopo la convalida riceverai l'email di conferma con il recapito del consulente: vi accorderete lì sul canale (videochiamata o telefono)."
            : "Dopo la convalida riceverai l'email di conferma con il recapito del professionista, per qualsiasi cosa dell'ultimo minuto."}
        </p>
      </div>
    );
  }

  return (
    <form className="pf-book" onSubmit={prenota}>
      {cambio && (
        <div className="pf-successo" style={{ marginBottom: 12 }}>
          <strong>Stai scegliendo un altro infermiere.</strong>
          <p style={{ margin: "6px 0 0", fontSize: 16 }}>Quando convalidi questa prenotazione, quella vecchia si annulla da sola e avvisiamo noi il tuo infermiere precedente.</p>
        </div>
      )}
      <label htmlFor="bw-servizio">Prestazione *</label>
      <select id="bw-servizio" required value={servizio} onChange={(e) => {
        const id = Number(e.target.value);
        setServizio(id);
        setScelti([]);
        setAvvisoScelta("");
        const k = services.find((s) => s.id === id)?.catalog_key;
        if (k) salvaRicordo({ prestazione: k });
      }}>
        <option value={0} disabled>Scegli la prestazione…</option>
        {services.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} · {eConsulenza(s) ? `1 ora · ${euro(s.price_cents)}/ora` : `${s.duration_min} min · ${euro(s.price_cents)}`}
          </option>
        ))}
      </select>
      {!servizio && <p className="pf-note">Scegli la prestazione che ti serve: vedrai giorni e orari disponibili.</p>}

      {servizio > 0 && <>
      {terapiaPossibile && (
        <>
          <label>Quante volte ti serve?</label>
          <div className="pf-scelta">
            <button type="button" id="bw-una-volta" className={`pf-scelta-btn${!terapia ? " sel" : ""}`} onClick={() => cambiaModo(false)}>Una volta sola</button>
            <button type="button" id="bw-terapia" className={`pf-scelta-btn${terapia ? " sel" : ""}`} onClick={() => cambiaModo(true)}>Più appuntamenti</button>
          </div>
          {terapia && (
            <p className="pf-note">
              Per una terapia che dura più giorni: tocca gli orari che ti servono, anche in giorni
              diversi (fino a {MAX_SERIE}, nelle prossime 4 settimane). Tocca di nuovo un orario per toglierlo.
            </p>
          )}
        </>
      )}
      <label>Giorno</label>
      <div className="pf-days" role="listbox" aria-label="Scegli il giorno">
        {giorni.map((g) => (
          <button
            type="button"
            key={g.iso}
            className={`pf-day${giorno === g.iso ? " sel" : ""}${giorniPieni[g.iso] ? " pieno" : ""}${inTerapia && giorniScelti.has(g.iso) ? " scelto" : ""}`}
            onClick={() => setGiorno(g.iso)}
            aria-selected={giorno === g.iso}
          >
            <span className="g">{g.giorno}</span>
            <span className="n">{g.numero}</span>
            <span className="g">{g.mese}</span>
          </button>
        ))}
      </div>

      <label>Orari disponibili</label>
      {caricamento ? (
        <p className="pf-note">Cerco gli orari liberi…</p>
      ) : slots.length === 0 ? (
        <p className="pf-note">
          {cercoPrimoLibero ? "Cerco il primo giorno disponibile…" : "Nessun orario libero in questo giorno: scegline un altro qui sopra (i giorni pieni sono in grigio)."}
        </p>
      ) : (
        <div className="pf-slots" role="listbox" aria-label="Scegli l'orario">
          {slots.map((s) => (
            <button
              type="button"
              key={s.start}
              className={`pf-slot${(inTerapia ? scelti.some((x) => x.start === s.start) : slot?.start === s.start) ? " sel" : ""}`}
              onClick={() => tocca(s)}
              aria-selected={inTerapia ? scelti.some((x) => x.start === s.start) : slot?.start === s.start}
            >
              {s.label}{tariffaNotturna(servizioSel, s) && " 🌙"}
            </button>
          ))}
        </div>
      )}
      {avvisoScelta && <p className="pf-errore" id="bw-avviso-scelta" style={{ marginTop: 8 }}>{avvisoScelta}</p>}
      {inTerapia && scelti.length > 0 && (
        <div className="pf-serie" id="bw-serie">
          <strong>I tuoi appuntamenti ({scelti.length}/{MAX_SERIE})</strong>
          <ul>
            {scelti.map((s) => (
              <li key={s.start}>
                <span>{quandoBreve(s.start)}{tariffaNotturna(servizioSel, s) && " 🌙"}</span>
                <button type="button" aria-label={`Togli ${quandoBreve(s.start)}`} onClick={() => setScelti(scelti.filter((x) => x.start !== s.start))}>✕</button>
              </li>
            ))}
          </ul>
          {scelti.length < 2 && <p className="pf-note" style={{ margin: "6px 0 0" }}>Scegline almeno un altro. Se ti serve un appuntamento solo, tocca «Una volta sola».</p>}
        </div>
      )}
      {agendaPiena && !cambio && (
        <AltriInfermieri
          professionalId={professionalId}
          servizio={servizio}
          consulenza={consulenza}
          zone={zone}
          comuneIniziale={comuneRicordato || (zone.length === 1 ? zone[0] : "")}
          nome={nomeProfessionista}
        />
      )}
      {!caricamento && !cercoPrimoLibero && (giorno === giorni[0]?.iso || (giorno === giorni[1]?.iso && new Date().getHours() >= 20)) && (
        <p className="pf-note" style={{ marginTop: 8 }}>Gli orari prima delle 10 si prenotano entro le 20 del giorno prima.</p>
      )}
      </>}

      {pronto && (
        <>
          {!consulenza && (
            <>
              <label>Per chi è la prestazione?</label>
              <div className="pf-scelta">
                <button type="button" className={`pf-scelta-btn${!perAltri ? " sel" : ""}`} onClick={() => { if (perAltri) setDati((d) => ({ ...d, salute: false })); setPerAltri(false); }}>Per me</button>
                <button type="button" className={`pf-scelta-btn${perAltri ? " sel" : ""}`} onClick={() => { if (!perAltri) setDati((d) => ({ ...d, salute: false })); setPerAltri(true); }}>Per un familiare</button>
              </div>

              {perAltri && (
                <>
                  <label htmlFor="bw-paziente">Nome del paziente *</label>
                  <input id="bw-paziente" required={perAltri} minLength={2} value={paziente} onChange={(e) => setPaziente(e.target.value)} placeholder="es. Maria Rossi" />
                </>
              )}
            </>
          )}

          <label htmlFor="bw-nome">{!consulenza && perAltri ? "Il tuo nome e cognome *" : "Nome e cognome *"}</label>
          <input id="bw-nome" required minLength={2} value={dati.name} onChange={(e) => setDati({ ...dati, name: e.target.value })} autoComplete="name" />

          <label htmlFor="bw-tel">{!consulenza && perAltri ? "Il tuo telefono *" : "Telefono *"}</label>
          <input id="bw-tel" required type="tel" minLength={6} value={dati.phone} onChange={(e) => setDati({ ...dati, phone: e.target.value })} autoComplete="tel" />

          <label htmlFor="bw-email">Email * <span style={{ fontWeight: 400 }}>(riceverai conferma e link per disdire)</span></label>
          <input id="bw-email" type="email" required value={dati.email} onChange={(e) => setDati({ ...dati, email: e.target.value })} autoComplete="email" />

          {consulenza ? (
            <p className="pf-note" style={{ marginTop: 2 }}>
              💻 La consulenza si svolge <strong>online (videochiamata) o per telefono</strong>: non serve
              indicare un indirizzo. Dopo la conferma riceverai il recapito del consulente per accordarvi sul canale.
            </p>
          ) : (
            <>
              <label htmlFor="bw-indirizzo">Dove deve venire l'infermiere? *</label>
              <input id="bw-indirizzo" required minLength={5} value={dati.address} onChange={(e) => setDati({ ...dati, address: e.target.value })} autoComplete="street-address" placeholder="Via e numero civico" />

              <label htmlFor="bw-citta">Città * {zone.length > 0 && <span style={{ fontWeight: 400 }}>(zone coperte: {zone.join(", ")})</span>}</label>
              <input id="bw-citta" required minLength={2} value={dati.city} onChange={(e) => setDati({ ...dati, city: e.target.value })} autoComplete="address-level2" list="bw-zone" />
              {zone.length > 0 && (
                <datalist id="bw-zone">
                  {zone.map((z) => <option key={z} value={z} />)}
                </datalist>
              )}
              {dati.city.trim().length >= 3 && zone.length > 0 && !zone.some((z) => stessoComune(z, dati.city)) && (
                <p className="pf-note" style={{ marginTop: -6, color: "#b45309" }}>
                  ⚠︎ {dati.city.trim()} non risulta tra le zone coperte da questo professionista:
                  se sei in una frazione vicina va bene, altrimenti <a href="/cerca">cerca chi copre la tua città</a>.
                </p>
              )}

              <p className="pf-note" style={{ marginTop: 2 }}>
                Per la tua privacy, <strong>non scrivere informazioni sulla tua salute</strong> (diagnosi,
                patologie) nei campi qui sopra: i dettagli clinici li darai direttamente al professionista.
              </p>
            </>
          )}

          {/* I testi sono le costanti TESTO_INFORMATIVA / TESTO_SALUTE (salvate come prova) */}
          <div className="pf-check">
            <input id="bw-privacy" type="checkbox" checked={dati.privacy} onChange={(e) => setDati({ ...dati, privacy: e.target.checked })} />
            <label htmlFor="bw-privacy" style={{ margin: 0, fontWeight: 400 }}>
              {TESTO_INFORMATIVA} (<a href="/privacy" target="_blank" rel="noopener">leggi l'informativa</a>) *
            </label>
          </div>
          {!consulenza && (
            <div className="pf-check">
              <input id="bw-salute" type="checkbox" checked={dati.salute} onChange={(e) => setDati({ ...dati, salute: e.target.checked })} />
              <label htmlFor="bw-salute" style={{ margin: 0, fontWeight: 400 }}>{TESTO_SALUTE} *</label>
            </div>
          )}

          {errore && <div className="pf-errore">{errore}</div>}

          {servizioSel && inTerapia && (
            <div style={{ background: "var(--iw-primary-soft)", borderRadius: 12, padding: "10px 14px", marginBottom: 12, fontSize: 16 }}>
              <strong>{servizioSel.name}</strong> · <strong>{scelti.length} appuntamenti</strong>, dal {new Date(scelti[0].start).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long" })} al {new Date(scelti[scelti.length - 1].start).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long" })} · prezzo indicativo {euro(servizioSel.price_cents)} ad appuntamento
              {scelti.some((s) => tariffaNotturna(servizioSel, s)) && ` (🌙 ${euro(prezzoSlot(servizioSel, scelti.find((s) => tariffaNotturna(servizioSel, s))))} quelli di notte)`}
            </div>
          )}
          {servizioSel && slot && !inTerapia && (
            <div style={{ background: "var(--iw-primary-soft)", borderRadius: 12, padding: "10px 14px", marginBottom: 12, fontSize: 16 }}>
              <strong>{servizioSel.name}</strong> · {new Date(slot.start).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long" })} alle <strong>{slot.label}</strong> · prezzo indicativo {consulenza ? `${euro(servizioSel.price_cents)}/ora` : euro(prezzoSlot(servizioSel, slot))}{!consulenza && tariffaNotturna(servizioSel, slot) && " 🌙 (tariffa notturna)"}
            </div>
          )}

          {/* 17/10/26 (DAC7): niente importo sul tasto, così la conferma non diventa un
              accordo sul prezzo; il prezzo resta solo come indicativo nel riquadro sopra */}
          <button className="pf-btn" style={{ width: "100%" }} disabled={invio}>
            {invio ? "Invio…" : inTerapia ? `Conferma i ${scelti.length} appuntamenti` : "Conferma prenotazione"}
          </button>
          <p className="pf-note" style={{ marginTop: 10, textAlign: "center" }}>
            Se cambi idea, la disdetta online è <strong>gratuita e senza penali</strong>.
          </p>
          <p className="pf-note" style={{ marginTop: 8 }}>
            {consulenza
              ? "Non paghi nulla online, nessuna carta richiesta: il compenso lo regoli direttamente con il consulente."
              : "Non paghi nulla online, nessuna carta richiesta: paghi direttamente all'infermiere dopo la prestazione."}
          </p>
        </>
      )}
      {!pronto && errore && <div className="pf-errore">{errore}</div>}
    </form>
  );
}
