import { sql } from "./db.js";

// Letture degli articoli (17/12/26) — la parte che parla col database. Le regole (chi si
// conta, soglia, testo) sono in lib/letture.js, che usa anche il browser.
//
// La tabella si crea da sola al primo uso (CREATE TABLE IF NOT EXISTS), come i registri
// privacy: il database di Render non è raggiungibile da fuori, quindi niente migrazione a
// mano. Lo stesso schema è scritto in db/schema.sql.
// Ogni funzione è «best-effort»: se il database non risponde, la pagina si apre lo stesso
// senza il numero delle letture.

let pronta = null;

async function crea() {
  await sql`
    CREATE TABLE IF NOT EXISTS article_views (
      article_id integer NOT NULL,
      day date NOT NULL DEFAULT CURRENT_DATE,
      views integer NOT NULL DEFAULT 0,
      CONSTRAINT article_views_pkey PRIMARY KEY (article_id, day)
    )`;
  // Cancellando un articolo spariscono anche le sue letture
  await sql`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'article_views_article_id_fkey') THEN
        ALTER TABLE article_views ADD CONSTRAINT article_views_article_id_fkey
          FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE;
      END IF;
    END $$`;
}

// Una sola creazione per processo; se fallisce si riprova alla richiesta successiva.
function assicuraLetture() {
  if (!pronta) pronta = crea().catch((e) => { pronta = null; throw e; });
  return pronta;
}

/** Conta (se va contata) un'apertura dell'articolo e restituisce il totale delle letture. */
export async function registraELeggi(articleId, conta) {
  try {
    await assicuraLetture();
    if (conta) {
      await sql`
        INSERT INTO article_views (article_id, day, views) VALUES (${articleId}, CURRENT_DATE, 1)
        ON CONFLICT (article_id, day) DO UPDATE SET views = article_views.views + 1`;
    }
    const [t] = await sql`SELECT COALESCE(SUM(views), 0)::int AS n FROM article_views WHERE article_id = ${articleId}`;
    return Number(t?.n) || 0;
  } catch (e) {
    console.log(`[letture] ${e?.message || e}`);
    return 0;
  }
}

/** Letture di tutti gli articoli: Map id → totale (vuota se il database non risponde). */
export async function lettureArticoli() {
  try {
    await assicuraLetture();
    const righe = await sql`SELECT article_id, SUM(views)::int AS n FROM article_views GROUP BY article_id`;
    return new Map(righe.map((r) => [Number(r.article_id), Number(r.n) || 0]));
  } catch (e) {
    console.log(`[letture] ${e?.message || e}`);
    return new Map();
  }
}
