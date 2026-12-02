import { db, body, type App } from '../app';
import { currentUser, requireOng } from '../auth';
import { HttpError, patch, selectMany, selectOne } from '../db';
import { ongProfileSchema, type Ong } from '../../src/schemas';

export function ongRoutes(app: App) {
  app.get('/ongs', (c) =>
    db(c, async (sql) =>
      c.json(
        await selectMany<Ong>(
          sql,
          "SELECT id, data FROM ongs WHERE status = 'aprovada' ORDER BY featured DESC, data->>'name' ASC",
        ),
      ),
    ),
  );

  app.get('/ongs/:id', (c) =>
    db(c, async (sql) => {
      const ong = await selectOne<Ong>(sql, 'ongs', c.req.param('id'));
      if (ong && ong.status !== 'aprovada') {
        const u = await currentUser(c, sql);
        if (!(u?.role === 'admin' || u?.uid === ong.ownerUid)) throw new HttpError(404, 'ONG não encontrada.');
      }
      if (!ong) throw new HttpError(404, 'ONG não encontrada.');
      return c.json(ong);
    }),
  );

  /** A ONG edita o próprio perfil (CNPJ e status não mudam por aqui). */
  app.put('/ong/profile', (c) =>
    db(c, async (sql) => {
      const { ong } = await requireOng(c, sql);
      const data = await body(c, ongProfileSchema.omit({ cnpj: true }));
      await patch(sql, 'ongs', ong.id, data);
      return c.json({ ok: true });
    }),
  );
}
