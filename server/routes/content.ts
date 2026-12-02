import { body, db, type App } from '../app';
import { HttpError, insert, newId, nowIso } from '../db';
import { contactSchema, donationSchema, sponsorLeadSchema } from '../../src/schemas';

const CONTENT_KINDS = ['partners', 'news', 'stories'] as const;
type Kind = (typeof CONTENT_KINDS)[number];
export const isKind = (k: string): k is Kind => (CONTENT_KINDS as readonly string[]).includes(k);

export function contentRoutes(app: App) {
  app.get('/content/:kind', (c) =>
    db(c, async (sql) => {
      const kind = c.req.param('kind');
      if (!isKind(kind)) throw new HttpError(404, 'Conteúdo não encontrado.');
      const order = kind === 'partners' ? "data->>'name' ASC" : "data->>'date' DESC";
      const r = await sql.query(`SELECT id, data FROM content WHERE kind = $1 ORDER BY ${order}`, [kind]);
      c.header('cache-control', 'public, max-age=60');
      return c.json(r.rows.map((x) => ({ ...x.data, id: x.id })));
    }),
  );

  app.get('/content/news/:id', (c) =>
    db(c, async (sql) => {
      const r = await sql.query("SELECT id, data FROM content WHERE kind = 'news' AND id = $1", [c.req.param('id')]);
      if (!r.rows[0]) throw new HttpError(404, 'Notícia não encontrada.');
      return c.json({ ...r.rows[0].data, id: r.rows[0].id });
    }),
  );

  // TODO PAGAMENTO: integrar o gateway (Pix / Mercado Pago / Stripe) aqui.
  // Hoje a doação é só registrada como "simulado", sem cobrança.
  app.post('/donations', (c) =>
    db(c, async (sql) => {
      const data = await body(c, donationSchema);
      await insert(sql, 'inbox', newId(), { ...data, kind: 'donations', status: 'simulado', createdAt: nowIso() });
      return c.json({ ok: true });
    }),
  );

  app.post('/sponsor-leads', (c) =>
    db(c, async (sql) => {
      const data = await body(c, sponsorLeadSchema);
      await insert(sql, 'inbox', newId(), { ...data, kind: 'sponsorLeads', createdAt: nowIso() });
      return c.json({ ok: true });
    }),
  );

  app.post('/contact', (c) =>
    db(c, async (sql) => {
      const data = await body(c, contactSchema);
      await insert(sql, 'inbox', newId(), { ...data, kind: 'contactMessages', createdAt: nowIso() });
      return c.json({ ok: true });
    }),
  );
}
