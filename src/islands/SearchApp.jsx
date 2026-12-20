import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { filtraProfessionisti, localitaCercate, comuneFraCercati } from "../lib/ricerca.js";
import { indiceSuggerimenti } from "../lib/suggerimenti.js";
import { euro, notteDaMostrare, prestazioniCercate, prezzoPrestazione } from "../lib/prezzi.js";
import { ordinaEquo, SPIEGAZIONE_ORDINE } from "../lib/ordine-equo.js";
import CampoRicerca from "./CampoRicerca.jsx";
import { leggiRicordo, salvaRicordo } from "../lib/ricordo.js";

const capitalizza = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Popup del segnaposto, costruito con textContent come in home: nome e foto
// arrivano dal profilo e non devono poter iniettare HTML nella pagina.
// Un nodo per segnaposto — lo stesso non si può appendere a due marcatori.
function popupScheda(p, comune) {
  const box = document.createElement("div");
  box.className = "pf-pin-popup";
  const foto = document.createElement("img");
  foto.src = p.photo_url || "/avatar-infermiere.svg";
  foto.alt = "";
  const testi = document.createElement("div");
  const nome = document.createElement("div");
  nome.className = "nome";
  nome.textContent = p.name;
  const prof = document.createElement("div");
  prof.className = "prof";
  // il comune del segnaposto: è lì che va a domicilio, non dove ha la sede
  prof.textContent = `${capitalizza(p.profession)} · ${comune}`;
  const link = document.createElement("a");
  link.href = `/p/${encodeURIComponent(p.slug)}`;
  link.textContent = "Vedi scheda e prenota →";
  testi.append(nome, prof, link);
  box.append(foto, testi);
  return box;
}

function Stelle({ pro }) {
  if (pro.review_count > 0) {
    const piene = Math.round(Number(pro.avg_rating));
    return (
      <span className="pf-stars">
        {"★".repeat(piene)}{"☆".repeat(5 - piene)}
        <span className="n">{String(pro.avg_rating).replace(".", ",")} ({pro.review_count} recensioni)</span>
      </span>
    );
  }
  if (pro.google_rating) {
    const v = parseFloat(String(pro.google_rating).replace(",", ".").match(/\d+(\.\d+)?/)?.[0] || "");
    const piene = v ? Math.round(v) : 5;
    return <span className="pf-stars">{"★".repeat(piene)}{"☆".repeat(5 - piene)}<span className="n">{pro.google_rating}</span></span>;
  }
  return <span className="pf-stars"><span className="n">Nuovo sulla piattaforma</span></span>;
}

function ListaAttesa({ zona }) {
  const [email, setEmail] = useState("");
  const [fatto, setFatto] = useState(false);
  const [errore, setErrore] = useState("");

  const invia = async (e) => {
    e.preventDefault();
    setErrore("");
    const r = await fetch("/api/lista-attesa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, zona }),
    });
    const d = await r.json();
    if (!r.ok) return setErrore(d.error || "Errore");
    setFatto(true);
  };

  if (fatto) return <div className="pf-successo">✅ Grazie! Ti scriveremo appena un professionista copre la tua zona.</div>;

  return (
    <form onSubmit={invia} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
      <input
        type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
        placeholder="La tua email" aria-label="La tua email per la lista d'attesa"
        style={{ flex: 1, minWidth: 200, border: "1px solid var(--iw-line)", borderRadius: "var(--iw-r-ctrl)", padding: "12px 14px", fontSize: 18, fontFamily: "inherit" }}
      />
      <button className="pf-btn">Avvisatemi</button>
      {errore && <div className="pf-errore" style={{ width: "100%" }}>{errore}</div>}
      <p className="pf-note" style={{ width: "100%", margin: 0 }}>
        Lasciando l'email accetti che la usiamo solo per avvisarti quando un professionista copre questa zona.
        Ti cancelli quando vuoi scrivendo a info@infermieriweb.it
        (<a href="/privacy" target="_blank" rel="noopener">informativa privacy</a>).
      </p>
    </form>
  );
}

export default function SearchApp() {
  // Senza ?q= nell'indirizzo si riparte dal comune già cercato in questa visita
  // (lib/ricordo.js): chi torna su «Trova un infermiere» non deve riscriverlo.
  const [q, setQ] = useState(() => {
    if (typeof window === "undefined") return "";
    const daUrl = new URLSearchParams(window.location.search).get("q");
    return daUrl ?? leggiRicordo().comune ?? "";
  });
  const [tutti, setTutti] = useState([]);
  const [opzioni, setOpzioni] = useState({});
  // il giorno di oggi secondo il server (ora di Roma): stesso ordine per tutti i visitatori
  const [oggi, setOggi] = useState(null);
  const [ordina, setOrdina] = useState("consigliati");
  const [caricamento, setCaricamento] = useState(true);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const markersRef = useRef([]);
  // la mappa (Leaflet) arriva dopo i risultati: i segnaposti si ridisegnano quando è pronta
  const [mappaPronta, setMappaPronta] = useState(false);
  const campoRef = useRef(null);

  useEffect(() => {
    fetch("/api/professionisti")
      .then((r) => r.json())
      .then((d) => {
        setTutti(d.professionisti || []);
        setOpzioni({ comuniFuoriRete: d.comuniFuoriRete || [] });
        setOggi(d.oggi || null);
      })
      .finally(() => setCaricamento(false));
  }, []);

  // La regola sta tutta in lib/ricerca.js: chi scrive una località vede solo
  // chi quella località la copre davvero. L'ordine («Consigliati») è l'ordine equo
  // di lib/ordine-equo.js, rifatto fra chi resta: primo orario libero più vicino,
  // poi a turno fra loro (cambia ogni giorno). Non toglie né aggiunge nessuno.
  const risultati = useMemo(
    () => ordinaEquo(filtraProfessionisti(tutti, q, opzioni), { oggi: oggi || undefined, primo: (p) => p.primo_giorno }),
    [q, tutti, opzioni, oggi]
  );

  // Le località scritte dal paziente: la mappa mostra i segnaposti solo di quelle.
  const localita = useMemo(() => localitaCercate(tutti, q, opzioni), [q, tutti, opzioni]);

  // Suggerimenti: riusano la lista già caricata. Si propone solo ciò che, scelto,
  // dà almeno un risultato insieme al resto di quello che si è scritto.
  const indice = useMemo(() => (tutti.length ? indiceSuggerimenti(tutti) : null), [tutti]);
  const verifica = useCallback((testo) => filtraProfessionisti(tutti, testo, opzioni).length > 0, [tutti, opzioni]);

  // Il sito ricorda comune e prestazione cercati (lib/ricordo.js), solo nel browser:
  // il comune se la ricerca ne indica UNO solo fra quelli della rete, la prestazione se
  // ne indica una sola (altrimenti la si dimentica: meglio nessuna che quella sbagliata).
  useEffect(() => {
    if (!tutti.length || !q.trim()) return;
    const voci = {};
    if (localita.length === 1) {
      const nomi = new Set();
      for (const p of tutti) for (const c of p.coverage || []) if (comuneFraCercati(c, localita)) nomi.add(c);
      if (nomi.size === 1) voci.comune = [...nomi][0];
    }
    const prest = prestazioniCercate(tutti, q, opzioni);
    voci.prestazione = prest.length === 1 && !prest[0].chiave.startsWith("nome:") ? prest[0].chiave : null;
    salvaRicordo(voci);
  }, [q, tutti, opzioni, localita]);

  // la ricerca resta nell'indirizzo: tornando indietro da una scheda la si ritrova
  useEffect(() => {
    const t = q.trim();
    const url = t ? `/cerca?q=${encodeURIComponent(t)}` : "/cerca";
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null, "", url);
  }, [q]);

  // Prezzi (9/10/26): niente «da X €» per infermiere. Se il paziente ha scelto o
  // scritto una prestazione precisa, ogni card mostra il prezzo DI QUELLA
  // prestazione, e solo allora si può ordinare per prezzo (vedi lib/prezzi.js).
  const cercate = useMemo(
    () => prestazioniCercate(tutti, q, opzioni).filter((c) => risultati.some((p) => prezzoPrestazione(p, c.chiave))),
    [q, tutti, opzioni, risultati]
  );
  // l'ordine per prezzo vale solo finché quella prestazione è fra le cercate
  const ordinaValido = ordina.startsWith("prezzo:") && !cercate.some((c) => `prezzo:${c.chiave}` === ordina) ? "consigliati" : ordina;

  const risultatiOrdinati = useMemo(() => {
    const arr = [...risultati];
    if (ordinaValido === "recensioni") arr.sort((a, b) => (Number(b.avg_rating) || 0) - (Number(a.avg_rating) || 0) || (b.review_count || 0) - (a.review_count || 0));
    else if (ordinaValido.startsWith("prezzo:")) {
      // chi non offre quella prestazione va in fondo; a parità resta l'ordine consigliato
      const chiave = ordinaValido.slice("prezzo:".length);
      const cents = (p) => prezzoPrestazione(p, chiave)?.prezzo ?? Infinity;
      arr.sort((a, b) => cents(a) - cents(b));
    }
    return arr;
  }, [risultati, ordinaValido]);

  // Mappa Leaflet
  useEffect(() => {
    let attivo = true;
    import("leaflet").then((mod) => {
      if (!attivo || leafletRef.current) return;
      const L = mod.default;
      import("leaflet/dist/leaflet.css");
      const map = L.map(mapRef.current, { scrollWheelZoom: false }).setView([42.3, 12.3], 6);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      leafletRef.current = { L, map };
      setMappaPronta(true);
    });
    return () => { attivo = false; };
  }, []);

  useEffect(() => {
    const ctx = leafletRef.current;
    if (!ctx) return;
    const { L, map } = ctx;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    const icona = L.divIcon({
      html: '<div style="width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#00897b;border:3px solid #fff;box-shadow:0 4px 12px rgba(11,57,84,.4);display:flex;align-items:center;justify-content:center;"><span style="transform:rotate(45deg);font-size:15px;">🩺</span></div>',
      className: "", iconSize: [34, 34], iconAnchor: [17, 34],
    });
    // un segnaposto per ogni zona coperta da ogni risultato
    const tutti = [];
    for (const p of risultati) {
      for (const pin of p.pins || []) {
        if (Number.isFinite(pin.lat) && Number.isFinite(pin.lng)) tutti.push({ p, pin });
      }
    }
    // se il paziente ha cercato un comune, la mappa mostra solo i segnaposti di
    // quel comune: cercando "Pisa" non ha senso allargare a tutta la Toscana per
    // far vedere le altre zone di chi ci lavora. Cercando una prestazione, tutti.
    const suComune = tutti.filter(({ pin }) => comuneFraCercati(pin.city, localita));
    const conPin = suComune.length ? suComune : tutti;

    for (const { p, pin } of conPin) {
      const marker = L.marker([pin.lat, pin.lng], { icon: icona }).addTo(map).bindPopup(popupScheda(p, pin.city));
      markersRef.current.push(marker);
    }
    if (conPin.length === 1) map.setView([conPin[0].pin.lat, conPin[0].pin.lng], 10);
    else if (conPin.length > 1) map.fitBounds(conPin.map(({ pin }) => [pin.lat, pin.lng]), { padding: [40, 40] });
  }, [risultati, caricamento, localita, mappaPronta]);

  return (
    <div className="pf-search-layout">
      <div>
        <form
          className="pf-searchbar"
          role="search"
          onSubmit={(e) => { e.preventDefault(); campoRef.current?.blur(); }}
        >
          <CampoRicerca
            valore={q}
            onCambia={setQ}
            onScegli={() => campoRef.current?.blur() /* la ricerca è già partita: via la tastiera, si vedono i risultati */}
            indice={indice}
            verifica={verifica}
            inputRef={campoRef}
            placeholder="Città o prestazione (es. Lucca, ECG)"
            etichetta="Cerca un professionista per città o prestazione"
          />
        </form>

        {!caricamento && risultati.length > 1 && (
          <div className="pf-ordina">
            <label htmlFor="pf-ordina">Ordina per</label>
            <select id="pf-ordina" value={ordinaValido} onChange={(e) => setOrdina(e.target.value)}>
              <option value="consigliati">Consigliati</option>
              <option value="recensioni">Migliori recensioni</option>
              {cercate.map((c) => (
                <option key={c.chiave} value={`prezzo:${c.chiave}`}>
                  {cercate.length === 1 ? "Prezzo più basso" : `Prezzo più basso: ${c.nome}`}
                </option>
              ))}
            </select>
            {ordinaValido === "consigliati" && <p className="pf-ordina-nota">{SPIEGAZIONE_ORDINE} <a href="/come-ordiniamo">Come ordiniamo →</a></p>}
          </div>
        )}

        {caricamento && <p className="pf-note">Caricamento professionisti…</p>}

        {!caricamento && risultati.length === 0 && (
          <div className="pf-panel">
            <h2>{tutti.length ? "Non ci siamo ancora arrivati" : "Nessun professionista disponibile"}</h2>
            <p style={{ color: "var(--iw-slate)" }}>
              In questa zona non c'è ancora un professionista della rete. Lasciaci la tua email:
              ti avvisiamo appena arriviamo — di solito apriamo prima le zone da cui riceviamo più richieste.
            </p>
            <ListaAttesa zona={q} />
            <p className="pf-note" style={{ marginTop: 14 }}>
              Oppure <a href="/professionisti">guarda le zone già coperte</a>.
            </p>
            <p className="pf-note" style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--iw-line)" }}>
              Sei un infermiere di questa zona? <a href="/lavora-con-noi">Entra nella rete (gratis)</a>.
            </p>
          </div>
        )}

        <div className="pf-pro-list">
          {risultatiOrdinati.map((p) => (
            <div className="pf-pro-card" key={p.id}>
              <img className="foto" src={p.photo_url || "/avatar-infermiere.svg"} alt={`Foto di ${p.name}`} width="72" height="72" loading="lazy" />
              <div className="info">
                <a className="nome" href={`/p/${p.slug}`}>{p.name}</a>
                <div className="prof">{capitalizza(p.profession)}</div>
                <Stelle pro={p} />
                <div className="zona">📍 {p.city}{p.coverage?.length > 1 ? ` e altre ${p.coverage.length - 1} zone` : ""} ({p.province})</div>
                {p.prossima && <div className="disponibilita"><span className="pf-dot"></span> Prossima disponibilità: <strong>{p.prossima.testo}</strong></div>}
                {cercate.map((c) => {
                  const s = prezzoPrestazione(p, c.chiave);
                  return s && (
                    <div className="prezzo" key={c.chiave}>
                      {s.nome}: <strong>{euro(s.prezzo)}</strong>
                      {notteDaMostrare(s.prezzo, s.notte) && <span className="notte"> · di notte {euro(s.notte)}</span>}
                    </div>
                  );
                })}
              </div>
              <a className="pf-btn" href={`/p/${p.slug}`}>Prenota servizio</a>
            </div>
          ))}
        </div>
      </div>

      <div className="pf-map" ref={mapRef} aria-label="Mappa dei risultati" />
    </div>
  );
}
