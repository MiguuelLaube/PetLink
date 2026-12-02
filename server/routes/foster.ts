import { z } from 'zod';
import { body, db, type App, type Ctx } from '../app';
import { requireOng, requireUser } from '../auth';
import { HttpError, insert, newId, nowIso, patch, selectMany, selectOne, tx, type Sql } from '../db';
import { addNotification, ongContact } from '../domain';
import { fosterInputSchema, type FosterRequest } from '../../src/schemas';

async function pendingForOng(c: Ctx, sql: Sql) {
  const { ong } = await requireOng(c, sql, true);
  const req = await selectOne<FosterRequest>(sql, 'foster_requests', c.req.param('id')!);
  if (!req || req.status !== 'pending') throw new HttpError(409, 'Esse pedido já foi tratado por outra ONG.');
  return { ong, req };
}

export function fosterRoutes(app: App) {
  app.post('/foster', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      const { input, photoUrls } = await body(
        c,
        z.object({ input: fosterInputSchema, photoUrls: z.array(z.string().url()).max(4) }),
      );
      const { consent: _c, ...data } = input;
      void _c;
      const id = newId();
      const ts = nowIso();
      await insert(sql, 'foster_requests', id, {
        ...data,
        photoUrls,
        requesterUid: u.uid,
        requesterName: u.name,
        requesterEmail: u.email,
        status: 'pending',
        createdAt: ts,
        updatedAt: ts,
      });
      return c.json({ id });
    }),
  );

  app.get('/me/foster', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      return c.json(
        await selectMany<FosterRequest>(
          sql,
          'SELECT id, data FROM foster_requests WHERE requester_uid = $1 ORDER BY created_at DESC',
          [u.uid],
        ),
      );
    }),
  );

  /** Para a ONG aprovada: pedidos pendentes (de todos) + os que ela já tratou. */
  app.get('/ong/foster', (c) =>
    db(c, async (sql) => {
      const { ong } = await requireOng(c, sql, true);
      return c.json(
        await selectMany<FosterRequest>(
          sql,
          "SELECT id, data FROM foster_requests WHERE status = 'pending' OR handled_by_ong_id = $1 ORDER BY created_at DESC",
          [ong.id],
        ),
      );
    }),
  );

  app.post('/foster/:id/accept', (c) =>
    db(c, async (sql) => {
      const { ong, req } = await pendingForOng(c, sql);
      await tx(sql, async () => {
        await patch(sql, 'foster_requests', req.id, {
          status: 'accepted',
          handledByOngId: ong.id,
          handledByOngName: ong.name,
          ongContact: ongContact(ong),
          updatedAt: nowIso(),
        });
        await addNotification(sql, {
          recipientUid: req.requesterUid,
          type: 'foster_accepted',
          title: `Acolhimento aceito: ${req.petName}`,
          message: `A ${ong.name} vai acolher ${req.petName}. O contato da ONG está em Minha conta › Lar temporário.`,
          relatedId: req.id,
        });
      });
      return c.json({ ok: true });
    }),
  );

  app.post('/foster/:id/decline', (c) =>
    db(c, async (sql) => {
      const { ong, req } = await pendingForOng(c, sql);
      const { reason } = await body(c, z.object({ reason: z.string().trim().min(5, 'Explique o motivo') }));
      await tx(sql, async () => {
        await patch(sql, 'foster_requests', req.id, {
          status: 'declined',
          handledByOngId: ong.id,
          handledByOngName: ong.name,
          rejectionReason: reason,
          updatedAt: nowIso(),
        });
        await addNotification(sql, {
          recipientUid: req.requesterUid,
          type: 'foster_declined',
          title: `Acolhimento não disponível: ${req.petName}`,
          message: `A ${ong.name} não conseguiu acolher ${req.petName} agora. Motivo: ${reason}`,
          relatedId: req.id,
        });
      });
      return c.json({ ok: true });
    }),
  );
}
