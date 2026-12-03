import { z } from 'zod';
import { body, db, type App } from '../app';
import { requireUser } from '../auth';
import { HttpError, nowIso, patch, selectMany, selectOne, tx } from '../db';
import { addHistory } from '../domain';
import { isKind } from './content';
import { createOngAccount, ongSignupSchema } from './auth';
import { newsSchema, partnerSchema, storySchema, type Ong, type Pet, type Solicitation, type UserProfile } from '../../src/schemas';
import { slugId } from '../../src/lib/id';

const contentSchemas = { partners: partnerSchema, news: newsSchema, stories: storySchema };
const INBOX = ['donations', 'sponsorLeads', 'contactMessages'];

export function adminRoutes(app: App) {
  // Todas as rotas /admin exigem admin.
  app.use('/admin/*', async (c, next) => {
    await db(c, (sql) => requireUser(c, sql, 'admin'));
    await next();
  });

  app.get('/admin/users', (c) =>
    db(c, async (sql) => {
      const r = await sql.query('SELECT id, data, role, ong_id, active, email FROM users ORDER BY created_at DESC');
      return c.json(
        r.rows.map((x) => ({ ...x.data, uid: x.id, role: x.role, ongId: x.ong_id ?? undefined, active: x.active, email: x.email }) as UserProfile),
      );
    }),
  );

  app.patch('/admin/users/:id', (c) =>
    db(c, async (sql) => {
      const { active } = await body(c, z.object({ active: z.boolean() }));
      await patch(sql, 'users', c.req.param('id'), { active });
      if (!active) await sql.query('DELETE FROM sessions WHERE user_id = $1', [c.req.param('id')]);
      return c.json({ ok: true });
    }),
  );

  app.get('/admin/ongs', (c) =>
    db(c, async (sql) => c.json(await selectMany<Ong>(sql, 'SELECT id, data FROM ongs ORDER BY created_at DESC'))),
  );

  /** O admin cria a conta da ONG (login + perfil), já aprovada para publicar pets. */
  app.post('/admin/ongs', (c) =>
    db(c, async (sql) => {
      const input = await body(c, ongSignupSchema);
      return c.json(await createOngAccount(sql, input, 'aprovada'));
    }),
  );

  app.patch('/admin/ongs/:id', (c) =>
    db(c, async (sql) => {
      const data = await body(
        c,
        z.object({
          status: z.enum(['pendente', 'aprovada', 'recusada']).optional(),
          motivoRecusa: z.string().trim().optional(),
          featured: z.boolean().optional(),
        }),
      );
      const upd: Record<string, unknown> = {};
      if (data.featured !== undefined) upd.featured = data.featured;
      if (data.status) {
        upd.status = data.status;
        upd.motivoRecusa = data.status === 'recusada' ? data.motivoRecusa ?? '' : null;
      }
      const ongId = c.req.param('id');
      await tx(sql, async () => {
        await patch(sql, 'ongs', ongId, upd);
        // ONG aprovada: os pets que esperavam a aprovação entram no catálogo.
        if (data.status === 'aprovada') {
          const waiting = await selectMany<Pet>(
            sql,
            "SELECT id, data FROM pets WHERE ong_id = $1 AND status_publicacao = 'em_analise'",
            [ongId],
          );
          for (const pet of waiting) {
            await patch(sql, 'pets', pet.id, { statusPublicacao: 'publicado', updatedAt: nowIso() });
            await addHistory(sql, pet.id, {
              type: 'publicacao',
              title: 'Publicado no catálogo',
              description: 'A ONG foi aprovada pela equipe PetLink e a ficha entrou no catálogo.',
              actorName: 'Equipe PetLink',
              actorRole: 'admin',
            });
          }
        }
      });
      return c.json({ ok: true });
    }),
  );

  app.get('/admin/pets', (c) =>
    db(c, async (sql) => c.json(await selectMany<Pet>(sql, 'SELECT id, data FROM pets ORDER BY created_at DESC'))),
  );

  /** Admin publica ou recusa um pet. */
  app.post('/admin/pets/:id/review', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql, 'admin');
      const { decision, reason } = await body(
        c,
        z.object({ decision: z.enum(['publicado', 'recusado']), reason: z.string().trim().optional() }),
      );
      const pet = await selectOne<Pet>(sql, 'pets', c.req.param('id'));
      if (!pet) throw new HttpError(404, 'Pet não encontrado.');
      await tx(sql, async () => {
        await patch(sql, 'pets', pet.id, {
          statusPublicacao: decision,
          motivoRecusa: decision === 'recusado' ? reason ?? '' : null,
          updatedAt: nowIso(),
        });
        await addHistory(sql, pet.id, {
          type: 'publicacao',
          title: decision === 'publicado' ? 'Publicado no catálogo' : 'Publicação recusada',
          description:
            decision === 'publicado'
              ? 'A ficha foi revisada pela equipe PetLink e está visível para adoção.'
              : `A ficha precisa de ajustes antes de ser publicada. Motivo: ${reason ?? '—'}`,
          actorName: u.name,
          actorRole: 'admin',
          actorUid: u.uid,
        });
      });
      return c.json({ ok: true });
    }),
  );

  app.get('/admin/solicitations', (c) =>
    db(c, async (sql) => c.json(await selectMany<Solicitation>(sql, 'SELECT id, data FROM solicitations'))),
  );

  /** Cria (sem id) ou substitui (com id) um item de conteúdo. */
  app.put('/admin/content/:kind/:id?', (c) =>
    db(c, async (sql) => {
      const kind = c.req.param('kind');
      if (!isKind(kind)) throw new HttpError(404, 'Conteúdo não encontrado.');
      const data = await body(c, contentSchemas[kind]);
      const id = c.req.param('id') || slugId('title' in data ? data.title : 'name' in data ? data.name : 'item');
      await sql.query(
        'INSERT INTO content (kind, id, data) VALUES ($1, $2, $3) ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data',
        [kind, id, data],
      );
      return c.json({ id });
    }),
  );

  app.delete('/admin/content/:kind/:id', (c) =>
    db(c, async (sql) => {
      await sql.query('DELETE FROM content WHERE kind = $1 AND id = $2', [c.req.param('kind'), c.req.param('id')]);
      return c.json({ ok: true });
    }),
  );

  app.get('/admin/inbox/:kind', (c) =>
    db(c, async (sql) => {
      const kind = c.req.param('kind');
      if (!INBOX.includes(kind)) throw new HttpError(404, 'Caixa não encontrada.');
      const r = await sql.query('SELECT id, data FROM inbox WHERE kind = $1 ORDER BY created_at DESC LIMIT 500', [kind]);
      return c.json(r.rows.map((x) => ({ ...x.data, id: x.id })));
    }),
  );
}
