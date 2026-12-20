export const prerender = false;

import { sql } from "../../lib/db.js";
import { coordinateComune, normalizza, comuniFuoriReteMemo, siglaComune } from "../../data/comuni.js";
import { jitterPerId } from "../../lib/geocode.js";
import { filtraProfessionisti } from "../../lib/ricerca.js";
import { ordineEquoDiOggi } from "../../lib/ordine-equo-server.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// Un segnaposto per ogni zona coperta: il professionista va a domicilio in tutti
// i comuni che ha indicato, non solo dove abita. Le coordinate escono dall'elenco
// dei comuni (sono comuni ISTAT validati in fase di inserimento), quindi nessuna
// chiamata esterna: la mappa è pronta subito.
// Dove più professionisti coprono lo stesso comune i segnaposti si scostano di
// qualche centinaio di metri, altrimenti si coprirebbero a vicenda e se ne
// vedrebbe uno solo.
export function segnapostiPerZona(righe) {
  const quantiSulComune = new Map();
  for (const p of righe) {
    for (const z of p.zone || []) {
      const k = normalizza(z.city);
      quantiSulComune.set(k, (quantiSulComune.get(k) || 0) + 1);
    }
  }

  for (const p of righe) {
    const pins = [];
    for (const z of p.zone || []) {
      const punto = coordinateComune(z.city, z.province);
      if (!punto) continue;
      const affollato = (quantiSulComune.get(normalizza(z.city)) || 0) > 1;
      const { lat, lng } = affollato ? jitterPerId(punto.lat, punto.lng, p.id) : punto;
      pins.push({ city: z.city, lat, lng });
    }
    // ripiego: comune sconosciuto all'elenco → resta il punto geocodificato del
    // profilo, così dalla mappa non sparisce nessuno
    if (!pins.length && p.lat != null && p.lng != null) {
      pins.push({ city: p.city, lat: Number(p.lat), lng: Number(p.lng) });
    }
    p.pins = pins;
    // la sigla della provincia di ogni zona, per i suggerimenti di /cerca
    // («Francavilla al Mare (CH)»)
    p.sigle = Object.fromEntries((p.zone || []).map((z) => [z.city, siglaComune(z.city, z.province)]));
    delete p.zone;
  }
  return righe;
}

// GET /api/professionisti?q=lucca — elenco professionisti attivi per ricerca/mappa,
// più i comuni fuori rete che servono alla ricerca nel browser.
// Conta SOLO chi offre prestazioni a domicilio: chi fa solo consulenze per
// colleghi (chiavi "consulenza-*") non è un infermiere da prenotare a casa,
// e si trova da /consulenza.
export async function GET({ url }) {
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  // l'ordine equo (primo orario libero di tutti, in memoria per 3 minuti) si calcola
  // mentre parte la query: nessuna attesa in più quando è già pronto
  const equoPronto = ordineEquoDiOggi();
  const righe = await sql`
    SELECT p.id, p.slug, p.name, p.profession, p.city, p.province, p.region,
           p.photo_url, p.lat, p.lng, p.bio, p.google_rating,
           COALESCE(r.avg_rating, 0) AS avg_rating,
           COALESCE(r.review_count, 0) AS review_count,
           COALESCE(c.cities, ARRAY[]::text[]) AS coverage,
           COALESCE(c.zone, '[]'::json) AS zone,
           COALESCE(sv.nomi, ARRAY[]::text[]) AS servizi,
           COALESCE(sv.prezzi, '[]'::json) AS prezzi
    FROM professionals p
    LEFT JOIN LATERAL (
      SELECT ROUND(AVG(rating)::numeric, 1) AS avg_rating, COUNT(*) AS review_count
      FROM reviews WHERE professional_id = p.id AND status = 'published'
    ) r ON TRUE
    LEFT JOIN LATERAL (
      SELECT array_agg(city ORDER BY city) AS cities,
             json_agg(json_build_object('city', city, 'province', province) ORDER BY city) AS zone
      FROM coverage_areas WHERE professional_id = p.id
    ) c ON TRUE
    LEFT JOIN LATERAL (
      SELECT array_agg(name ORDER BY sort) AS nomi,
             -- il prezzo di OGNI prestazione (di giorno e, se c'è, di notte): /cerca lo
             -- mostra solo per la prestazione cercata (lib/prezzi.js). Niente prezzo
             -- minimo per infermiere: confronterebbe prestazioni diverse.
             json_agg(json_build_object('k', catalog_key, 'nome', name, 'prezzo', price_cents, 'notte', price_notte_cents) ORDER BY sort) AS prezzi
      FROM services
      WHERE professional_id = p.id AND active AND catalog_key NOT LIKE 'consulenza-%'
    ) sv ON TRUE
    WHERE p.status = 'active' AND EXISTS (SELECT 1 FROM services WHERE professional_id = p.id AND active AND catalog_key NOT LIKE 'consulenza-%')
    ORDER BY p.id`;

  // ORDINE EQUO (9/10/26, lib/ordine-equo.js): prima chi ha il primo orario libero più
  // vicino, a parità di giorno a turno (cambia ogni giorno). Prima era alfabetico e chi
  // aveva il nome che veniva prima stava sempre in cima. Ogni riga porta il giorno del
  // suo primo orario libero (primo_giorno) e la risposta il giorno di oggi a Roma: /cerca
  // rifà lo stesso ordine sui risultati che restano dopo il filtro (turno fra loro).
  // Chi esce lo decide solo lib/ricerca.js.
  const equo = await equoPronto;
  for (const r of righe) {
    r.primo_giorno = equo.primo.get(Number(r.id)) ?? null;
    r.prossima = equo.prossima?.get(Number(r.id)) ?? null;
  }
  const rows = equo.ordina(righe);

  segnapostiPerZona(rows);

  // i comuni veri NON coperti che si potrebbero confondere con la rete: la
  // ricerca nel browser li usa per non pescare San Giovanni Teatino quando si
  // scrive "San Giovanni Rotondo" (vedi lib/ricerca.js)
  const fuori = comuniFuoriReteMemo(rows);
  const trovati = filtraProfessionisti(rows, q, { comuniFuoriRete: fuori });
  return json({ professionisti: q ? equo.ordina(trovati) : trovati, comuniFuoriRete: fuori, oggi: equo.oggi });
}
