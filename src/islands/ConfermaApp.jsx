import React, { useEffect, useRef, useState } from "react";

// Il tasto di convalida: il click umano è il punto — i filtri antispam delle
// caselle email "visitano" i link, ma non premono bottoni.
export default function ConfermaApp() {
  // Il token si legge dall'indirizzo DOPO l'idratazione (20/12/26): il server non lo conosce e
  // disegna «Sto convalidando…»; leggerlo prima faceva disegnare al browser un'altra cosa
  // (errore React #418). null = non ancora letto.
  const [token, setToken] = useState(null);
  const [stato, setStato] = useState("invio"); // invio | fatto | errore
  const partito = useRef(false);
  const [errore, setErrore] = useState("");
  const [cancelToken, setCancelToken] = useState("");
  // terapia lunga: quanti appuntamenti ha convalidato il tocco (0 = prenotazione singola)
  const [quanti, setQuanti] = useState(0);

  // La richiesta e il suo esito sono separati: lo stato si aggiorna solo quando arriva la risposta.
  const invia = (t) =>
    fetch("/api/conferma", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: t }),
    }).then((r) => r.json().then((d) => ({ ok: r.ok, d })));
  const applica = ({ ok, d }) => {
    if (!ok) { setErrore(d.error || "Errore imprevisto"); return setStato("errore"); }
    setCancelToken(d.cancel_token || "");
    setQuanti(Number(d.quanti) || 0);
    setStato("fatto");
  };
  const sbagliato = () => {
    setErrore("Problema di connessione: riprova tra un attimo");
    setStato("errore");
  };
  const convalida = () => {
    setStato("invio");
    setErrore("");
    invia(token).then(applica, sbagliato);
  };

  useEffect(() => {
    if (partito.current) return;
    partito.current = true;
    const t = new URLSearchParams(window.location.search).get("token") || "";
    // dato esterno (indirizzo della pagina), letto una volta dopo l'idratazione
    setToken(t);
    if (t) invia(t).then(applica, sbagliato);
  }, []);

  if (token === "") {
    return <div className="pf-errore">Link non valido: apri il tasto "Convalida" che trovi nell'email di prenotazione.</div>;
  }

  if (stato === "fatto" && quanti > 1) {
    return (
      <div className="pf-successo">
        <strong>{quanti} appuntamenti confermati ✅</strong>
        <p style={{ margin: "10px 0 0" }}>
          Il professionista è stato avvisato e confermerà le date una per una. Ti abbiamo
          inviato l'email definitiva con l'elenco: accanto a ogni data c'è il link per
          gestirla o disdirla (gratis), senza toccare le altre.
        </p>
      </div>
    );
  }

  if (stato === "fatto") {
    return (
      <div className="pf-successo">
        <strong>Prenotazione confermata ✅</strong>
        <p style={{ margin: "10px 0 0" }}>
          Il professionista è stato avvisato: ti aspetta all'orario scelto. Ti abbiamo
          inviato l'email definitiva con tutti i dettagli e il link per gestire o
          disdire (gratis) se cambiano i piani.
        </p>
        {cancelToken && (
          <p style={{ margin: "10px 0 0" }}>
            <a href={`/prenotazione?token=${cancelToken}`}>Gestisci la prenotazione da qui</a>
          </p>
        )}
      </div>
    );
  }

  if (stato === "errore") {
    return (
      <div>
        <div className="pf-errore">{errore}</div>
        <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="pf-btn secondario" onClick={convalida}>Riprova</button>
          <a className="pf-btn" href="/cerca">Prenota di nuovo</a>
        </div>
      </div>
    );
  }

  return (
    <div style={{ textAlign: "center" }}>
      <p style={{ color: "var(--iw-slate)", fontSize: 18 }}>Sto convalidando la tua prenotazione…</p>
    </div>
  );
}
