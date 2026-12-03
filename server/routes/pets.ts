import { z } from 'zod';
import { body, db, type App } from '../app';
import { currentUser, requireOng, requireUser } from '../auth';
import { HttpError, insert, nowIso, patch, selectMany, selectOne, tx, type Sql } from '../db';
import { addHistory } from '../domain';
import { PET_STATUS, petInputSchema, type HistoryEntry, type Pet } from '../../src/schemas';
import { slugId } from '../../src/lib/id';
import { todayIso } from '../../src/lib/dates';

/** Pet visível para quem pede: publicado, ou da ONG da pessoa, ou admin. */
async function visiblePet(c: Parameters<typeof currentUser>[0], sql: Sql, id: string) {
  const pet = await selectOne<Pet>(sql, 'pets', id);
  if (!pet) return null;
  if (pet.statusPublicacao === 'publicado' && (await ongApproved(sql, pet.ongId))) return pet;
  const u = await currentUser(c, sql);
  if (u?.role === 'admin' || (u?.role === 'ong' && u.ongId === pet.ongId)) return pet;
  return null;
}

async function ongApproved(sql: Sql, ongId: string) {
  return !!(await sql.query("SELECT 1 FROM ongs WHERE id = $1 AND status = 'aprovada'", [ongId])).rowCount;
}

/** Só aparece no catálogo: pet publicado de ONG aprovada (ONG suspensa some do catálogo). */
const PUBLIC = "p.status_publicacao = 'publicado' AND EXISTS (SELECT 1 FROM ongs o WHERE o.id = p.ong_id AND o.status = 'aprovada')";

/** Pet da ONG logada, ou 404. */
async function ownPet(c: Parameters<typeof currentUser>[0], sql: Sql, id: string) {
  const { user, ong } = await requireOng(c, sql);
  const pet = await selectOne<Pet>(sql, 'pets', id);
  if (!pet || pet.ongId !== ong.id) throw new HttpError(404, 'Pet não encontrado.');
  return { user, ong, pet };
}

export function petRoutes(app: App) {
  app.get('/pets', (c) =>
    db(c, async (sql) =>
      c.json(await selectMany<Pet>(sql, `SELECT p.id, p.data FROM pets p WHERE ${PUBLIC} ORDER BY p.created_at DESC`)),
    ),
  );

  app.get('/ongs/:id/pets', (c) =>
    db(c, async (sql) => {
      const ongId = c.req.param('id');
      let all = c.req.query('all') === '1';
      if (all) {
        const u = await currentUser(c, sql);
        all = u?.role === 'admin' || (u?.role === 'ong' && u.ongId === ongId);
      }
      const where = all ? 'p.ong_id = $1' : `p.ong_id = $1 AND ${PUBLIC}`;
      return c.json(await selectMany<Pet>(sql, `SELECT p.id, p.data FROM pets p WHERE ${where} ORDER BY p.created_at DESC`, [ongId]));
    }),
  );

  app.get('/pets/:id', (c) =>
    db(c, async (sql) => {
      const pet = await visiblePet(c, sql, c.req.param('id'));
      if (!pet) throw new HttpError(404, 'Pet não encontrado.');
      return c.json(pet);
    }),
  );

  app.get('/pets/:id/history', (c) =>
    db(c, async (sql) => {
      const id = c.req.param('id');
      if (!(await visiblePet(c, sql, id))) throw new HttpError(404, 'Pet não encontrado.');
      return c.json(
        await selectMany<HistoryEntry>(sql, 'SELECT id, data FROM pet_history WHERE pet_id = $1 ORDER BY date DESC', [id]),
      );
    }),
  );

  /**
   * Cadastro pela ONG: se a ONG já foi aprovada, o pet vai direto para o catálogo.
   * ONG ainda pendente: o pet fica "em análise" e é publicado quando o admin aprovar a ONG.
   */
  app.post('/ong/pets', (c) =>
    db(c, async (sql) => {
      const { user, ong } = await requireOng(c, sql);
      const { input, originFosterId } = await body(
        c,
        z.object({ input: petInputSchema, originFosterId: z.string().optional() }),
      );
      if (originFosterId) {
        const r = await sql.query(
          "SELECT 1 FROM foster_requests WHERE id = $1 AND handled_by_ong_id = $2 AND status = 'accepted'",
          [originFosterId, ong.id],
        );
        if (!r.rowCount) throw new HttpError(403, 'Esse pedido de lar temporário não foi aceito pela sua ONG.');
      }
      const id = slugId(input.name);
      const now = nowIso();
      const publish = ong.status === 'aprovada';
      await tx(sql, async () => {
        await insert(sql, 'pets', id, {
          ...input,
          ongId: ong.id,
          ongName: ong.name,
          status: 'Disponível',
          statusPublicacao: publish ? 'publicado' : 'em_analise',
          motivoRecusa: null,
          entryDate: todayIso(),
          createdAt: now,
          updatedAt: now,
          ...(originFosterId ? { originFosterId } : {}),
        });
        await addHistory(sql, id, {
          type: originFosterId ? 'triagem_acolhimento' : 'cadastro_ong',
          title: originFosterId ? 'Resgatado e acolhido' : 'Cadastrado pela ONG',
          description: originFosterId
            ? `${input.name} chegou por um pedido de lar temporário e foi acolhido(a) pela ${ong.name}.`
            : `${input.name} foi cadastrado(a) pela ${ong.name}${publish ? ' e já está no catálogo' : ' e aguarda a aprovação da ONG'}.`,
          actorName: ong.name,
          actorRole: 'ong',
          actorUid: user.uid,
        });
        if (originFosterId) await patch(sql, 'foster_requests', originFosterId, { promotedToPetId: id, updatedAt: now });
      });
      return c.json({ id });
    }),
  );

  /**
   * Edição pela ONG: com a ONG aprovada, a ficha continua (ou volta a ficar) publicada.
   * Se o admin tinha ocultado o pet, a edição volta para "em análise" e o admin decide.
   */
  app.put('/ong/pets/:id', (c) =>
    db(c, async (sql) => {
      const { user, ong, pet } = await ownPet(c, sql, c.req.param('id'));
      const { input } = await body(c, z.object({ input: petInputSchema }));
      const next = pet.statusPublicacao === 'recusado' || ong.status !== 'aprovada' ? 'em_analise' : 'publicado';
      await tx(sql, async () => {
        await patch(sql, 'pets', pet.id, { ...input, statusPublicacao: next, motivoRecusa: null, updatedAt: nowIso() });
        await addHistory(sql, pet.id, {
          type: 'edicao_dados',
          title: 'Dados atualizados',
          description:
            next === 'publicado'
              ? 'A ONG atualizou a ficha.'
              : 'A ONG atualizou a ficha. Ela volta ao catálogo depois da revisão da equipe PetLink.',
          actorName: ong.name,
          actorRole: 'ong',
          actorUid: user.uid,
        });
      });
      return c.json({ ok: true });
    }),
  );

  app.patch('/ong/pets/:id/status', (c) =>
    db(c, async (sql) => {
      const { pet } = await ownPet(c, sql, c.req.param('id'));
      const { status } = await body(c, z.object({ status: z.enum(PET_STATUS) }));
      await patch(sql, 'pets', pet.id, { status, updatedAt: nowIso() });
      return c.json({ ok: true });
    }),
  );

  app.delete('/pets/:id', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql, 'ong', 'admin');
      const id = c.req.param('id');
      if (u.role === 'ong') await ownPet(c, sql, id);
      await sql.query('DELETE FROM pets WHERE id = $1', [id]);
      return c.json({ ok: true });
    }),
  );
}
