import { z } from 'zod';
import { body, db, type App } from '../app';
import { requireUser } from '../auth';
import { patch, selectMany } from '../db';
import { phoneSchema, type AppNotification } from '../../src/schemas';

export function meRoutes(app: App) {
  app.patch('/me', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      const data = await body(c, z.object({ name: z.string().trim().min(3).optional(), phone: phoneSchema.optional() }));
      await patch(sql, 'users', u.uid, data);
      return c.json({ ok: true });
    }),
  );

  app.get('/me/favorites', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      const r = await sql.query('SELECT pet_id FROM favorites WHERE user_id = $1 ORDER BY created_at DESC', [u.uid]);
      return c.json(r.rows.map((x) => x.pet_id as string));
    }),
  );

  app.put('/me/favorites/:petId', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      await sql.query('INSERT INTO favorites (user_id, pet_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [u.uid, c.req.param('petId')]);
      return c.json({ ok: true });
    }),
  );

  app.delete('/me/favorites/:petId', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      await sql.query('DELETE FROM favorites WHERE user_id = $1 AND pet_id = $2', [u.uid, c.req.param('petId')]);
      return c.json({ ok: true });
    }),
  );

  /** Copia os favoritos feitos sem login para a conta. */
  app.post('/me/favorites/merge', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      const { ids } = await body(c, z.object({ ids: z.array(z.string().max(80)).max(200) }));
      if (ids.length) {
        await sql.query(
          'INSERT INTO favorites (user_id, pet_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING',
          [u.uid, ids],
        );
      }
      return c.json({ ok: true });
    }),
  );

  app.get('/me/notifications', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      return c.json(
        await selectMany<AppNotification>(
          sql,
          'SELECT id, data FROM notifications WHERE recipient_uid = $1 ORDER BY created_at DESC LIMIT 100',
          [u.uid],
        ),
      );
    }),
  );

  app.post('/me/notifications/:id/read', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      await sql.query(
        `UPDATE notifications SET read = true, data = data || '{"read":true}' WHERE id = $1 AND recipient_uid = $2`,
        [c.req.param('id'), u.uid],
      );
      return c.json({ ok: true });
    }),
  );
}
