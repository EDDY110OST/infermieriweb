export const prerender = false;

import { sql } from "../../lib/db.js";
import { alternativePer } from "../../lib/cambio.js";
import { consenti, ipDa } from "../../lib/ratelimit.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// GET /api/alternative?professional_id=1&service_id=2&comune=Lucca
// Proposta di Eduard (20/12/2026): quando un infermiere non ha orari liberi per quella
// prestazione, la sua scheda propone altri infermieri. Stessa regola del cambio
// infermiere (lib/cambio.js → alternativePer): solo chi copre ESATTAMENTE quel comune e fa
// la STESSA prestazione, nell'ordine equo. Qui in più si tengono solo quelli che un orario
// libero ce l'hanno davvero. Nessun dato del paziente: solo comune e prestazione,
// che restano nella richiesta e non vengono salvati.
export async function GET({ url, request }) {
  const professionalId = Number(url.searchParams.get("professional_id"));
  const serviceId = Number(url.searchParams.get("service_id"));
  const comune = String(url.searchParams.get("comune") || "").trim().slice(0, 80);
  if (!professionalId || !serviceId) return json({ error: "Parametri mancanti" }, 400);

  if (!(await consenti(`alternative:${ipDa(request)}`, 60, 10))) {
    return json({ error: "Troppe richieste: riprova fra qualche minuto." }, 429);
  }

  const [s] = await sql`
    SELECT catalog_key FROM services
    WHERE id = ${serviceId} AND professional_id = ${professionalId} AND active AND deleted_at IS NULL`;
  if (!s?.catalog_key) return json({ alternative: [] });

  const consulenza = String(s.catalog_key).startsWith("consulenza-");
  // a domicilio senza comune non si propone nessuno: la regola delle località prima di tutto
  if (!consulenza && !comune) return json({ alternative: [], serveComune: true });

  const righe = await alternativePer({ catalog_key: s.catalog_key, professional_id: professionalId, city: comune });
  const alternative = righe
    .filter((p) => p.prossima)
    .slice(0, 5)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      city: p.city,
      province: p.province,
      photo_url: p.photo_url,
      service_id: p.service_id,
      prossima: p.prossima.testo,
    }));
  return json({ alternative });
}
