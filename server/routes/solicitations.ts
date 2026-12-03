import { z } from 'zod';
import { body, db, type App, type Ctx } from '../app';
import { requireOng, requireUser } from '../auth';
import { HttpError, insert, newId, nowIso, patch, selectMany, selectOne, tx, type Sql } from '../db';
import { addHistory, addNotification, firstName, ongContact } from '../domain';
import { adoptionQuestionnaireSchema, type Pet, type Solicitation, type SolicitationStatus } from '../../src/schemas';

const OPEN: SolicitationStatus[] = ['pending', 'in_review', 'approved'];

/** Pedido da ONG logada, ou 404. */
async function ongSolicitation(c: Ctx, sql: Sql) {
  const { user, ong } = await requireOng(c, sql);
  const sol = await selectOne<Solicitation>(sql, 'solicitations', c.req.param('id')!);
  if (!sol || sol.ongId !== ong.id) throw new HttpError(404, 'Pedido não encontrado.');
  return { user, ong, sol };
}

export function solicitationRoutes(app: App) {
  /** Adotante envia o questionário. */
  app.post('/solicitations', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql, 'user');
      const { petId, form } = await body(c, z.object({ petId: z.string(), form: adoptionQuestionnaireSchema }));
      const pet = await selectOne<Pet>(sql, 'pets', petId);
      const ongOk = pet && (await sql.query("SELECT 1 FROM ongs WHERE id = $1 AND status = 'aprovada'", [pet.ongId])).rowCount;
      if (!pet || pet.statusPublicacao !== 'publicado' || !ongOk) throw new HttpError(404, 'Pet não encontrado.');
      if (pet.status === 'Adotado') throw new HttpError(409, `${pet.name} já foi adotado(a).`);
      const dup = await sql.query(
        'SELECT 1 FROM solicitations WHERE pet_id = $1 AND adopter_uid = $2 AND status = ANY($3)',
        [petId, u.uid, OPEN],
      );
      if (dup.rowCount) throw new HttpError(409, 'Você já tem um pedido em andamento para este pet.');
      const id = newId();
      const ts = nowIso();
      await tx(sql, async () => {
        await insert(sql, 'solicitations', id, {
          ...form,
          petId: pet.id,
          petName: pet.name,
          petImage: pet.mainImage,
          ongId: pet.ongId,
          ongName: pet.ongName,
          adopterUid: u.uid,
          status: 'pending',
          createdAt: ts,
          updatedAt: ts,
        });
        await addHistory(sql, pet.id, {
          type: 'solicitacao_adocao',
          title: 'Novo pedido de adoção',
          description: `${firstName(form.requesterName)} demonstrou interesse e enviou o questionário.`,
          actorName: firstName(form.requesterName),
          actorRole: 'adotante',
          actorUid: u.uid,
        });
      });
      return c.json({ id });
    }),
  );

  app.get('/me/solicitations', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      return c.json(
        await selectMany<Solicitation>(
          sql,
          'SELECT id, data FROM solicitations WHERE adopter_uid = $1 ORDER BY created_at DESC',
          [u.uid],
        ),
      );
    }),
  );

  app.get('/ong/solicitations', (c) =>
    db(c, async (sql) => {
      const { ong } = await requireOng(c, sql);
      return c.json(
        await selectMany<Solicitation>(sql, 'SELECT id, data FROM solicitations WHERE ong_id = $1 ORDER BY created_at DESC', [ong.id]),
      );
    }),
  );

  app.post('/solicitations/:id/review', (c) =>
    db(c, async (sql) => {
      const { sol } = await ongSolicitation(c, sql);
      if (sol.status !== 'pending') throw new HttpError(409, 'Esse pedido já foi analisado.');
      await patch(sql, 'solicitations', sol.id, { status: 'in_review', updatedAt: nowIso() });
      return c.json({ ok: true });
    }),
  );

  /** ONG aprova: libera o contato e o pet fica "Em Processo". */
  app.post('/solicitations/:id/approve', (c) =>
    db(c, async (sql) => {
      const { user, ong, sol } = await ongSolicitation(c, sql);
      if (!['pending', 'in_review'].includes(sol.status)) throw new HttpError(409, 'Esse pedido não pode mais ser aprovado.');
      await tx(sql, async () => {
        await patch(sql, 'solicitations', sol.id, { status: 'approved', ongContact: ongContact(ong), updatedAt: nowIso() });
        await patch(sql, 'pets', sol.petId, { status: 'Em Processo', updatedAt: nowIso() });
        await addHistory(sql, sol.petId, {
          type: 'adocao_aprovada',
          title: 'Pedido aprovado',
          description: `A ONG aprovou o pedido de ${firstName(sol.requesterName)}. Agora vem a entrevista, a visita e o termo.`,
          actorName: ong.name,
          actorRole: 'ong',
          actorUid: user.uid,
        });
        await addNotification(sql, {
          recipientUid: sol.adopterUid,
          type: 'adoption_approved',
          title: `Pedido aprovado: ${sol.petName}`,
          message: `A ${ong.name} aprovou seu pedido. O contato da ONG já está liberado em Minhas adoções.`,
          relatedId: sol.id,
        });
      });
      return c.json({ ok: true });
    }),
  );

  /** ONG recusa (motivo obrigatório). Se estava aprovado, o pet volta a "Disponível". */
  app.post('/solicitations/:id/reject', (c) =>
    db(c, async (sql) => {
      const { user, ong, sol } = await ongSolicitation(c, sql);
      const { reason } = await body(c, z.object({ reason: z.string().trim().min(5, 'Explique o motivo') }));
      if (!OPEN.includes(sol.status)) throw new HttpError(409, 'Esse pedido já foi encerrado.');
      await tx(sql, async () => {
        await patch(sql, 'solicitations', sol.id, { status: 'rejected', rejectionReason: reason, updatedAt: nowIso() });
        if (sol.status === 'approved') await patch(sql, 'pets', sol.petId, { status: 'Disponível', updatedAt: nowIso() });
        await addHistory(sql, sol.petId, {
          type: 'adocao_negada',
          title: 'Pedido não aprovado',
          description: `O pedido de ${firstName(sol.requesterName)} não seguiu adiante.`,
          actorName: ong.name,
          actorRole: 'ong',
          actorUid: user.uid,
        });
        await addNotification(sql, {
          recipientUid: sol.adopterUid,
          type: 'adoption_rejected',
          title: `Pedido não aprovado: ${sol.petName}`,
          message: `A ${ong.name} analisou seu pedido e não pôde aprová-lo. Motivo: ${reason}`,
          relatedId: sol.id,
        });
      });
      return c.json({ ok: true });
    }),
  );

  /** ONG conclui: pet "Adotado" e os outros pedidos abertos do pet são encerrados. */
  app.post('/solicitations/:id/complete', (c) =>
    db(c, async (sql) => {
      const { user, ong, sol } = await ongSolicitation(c, sql);
      if (sol.status !== 'approved') throw new HttpError(409, 'Só pedidos aprovados podem ser concluídos.');
      const others = await selectMany<Solicitation>(
        sql,
        'SELECT id, data FROM solicitations WHERE pet_id = $1 AND id <> $2 AND status = ANY($3)',
        [sol.petId, sol.id, OPEN],
      );
      await tx(sql, async () => {
        await patch(sql, 'solicitations', sol.id, { status: 'completed', updatedAt: nowIso() });
        await patch(sql, 'pets', sol.petId, { status: 'Adotado', updatedAt: nowIso() });
        await addHistory(sql, sol.petId, {
          type: 'adocao_concluida',
          title: 'Adoção concluída',
          description: `${sol.petName} foi para o novo lar com ${firstName(sol.requesterName)}. O acompanhamento pós-adoção começa agora.`,
          actorName: ong.name,
          actorRole: 'ong',
          actorUid: user.uid,
        });
        await addNotification(sql, {
          recipientUid: sol.adopterUid,
          type: 'adoption_completed',
          title: `Bem-vindo(a) à família, ${sol.petName}!`,
          message: `A ${ong.name} registrou a adoção como concluída. Obrigado por adotar com responsabilidade.`,
          relatedId: sol.id,
        });
        for (const o of others) {
          const reason = `${sol.petName} foi adotado(a) por outra família.`;
          await patch(sql, 'solicitations', o.id, { status: 'rejected', rejectionReason: reason, updatedAt: nowIso() });
          await addNotification(sql, {
            recipientUid: o.adopterUid,
            type: 'adoption_rejected',
            title: `Pedido encerrado: ${o.petName}`,
            message: `${reason} Que tal conhecer outros animais no catálogo?`,
            relatedId: o.id,
          });
        }
      });
      return c.json({ ok: true });
    }),
  );

  /** Adotante desiste. Se estava aprovado, o pet volta a "Disponível". */
  app.post('/solicitations/:id/cancel', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      const sol = await selectOne<Solicitation>(sql, 'solicitations', c.req.param('id'));
      if (!sol || sol.adopterUid !== u.uid) throw new HttpError(404, 'Pedido não encontrado.');
      if (!OPEN.includes(sol.status)) throw new HttpError(409, 'Esse pedido já foi encerrado.');
      await tx(sql, async () => {
        await patch(sql, 'solicitations', sol.id, { status: 'canceled', updatedAt: nowIso() });
        if (sol.status === 'approved') await patch(sql, 'pets', sol.petId, { status: 'Disponível', updatedAt: nowIso() });
      });
      return c.json({ ok: true });
    }),
  );
}
