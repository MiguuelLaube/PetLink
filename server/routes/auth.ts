import { z } from 'zod';
import { body, db, type App } from '../app';
import { endSession, hashPassword, currentUser, requireUser, startSession, verifyPassword } from '../auth';
import { HttpError, insert, nowIso, newId, patch, selectOne, tx } from '../db';
import { emailSchema, ongProfileSchema, passwordSchema, phoneSchema, type Ong } from '../../src/schemas';
import { slugId } from '../../src/lib/id';

const adopterSchema = z.object({
  name: z.string().trim().min(3),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

export const ongSignupSchema = ongProfileSchema.extend({ responsible: z.string().trim().min(3), password: passwordSchema });

/** Cria o usuário 'ong' e a ONG juntos. Usado no cadastro público (pendente) e pelo admin (aprovada). */
export async function createOngAccount(
  sql: import('../db').Sql,
  input: z.output<typeof ongSignupSchema>,
  status: 'pendente' | 'aprovada',
) {
  const { responsible, password, ...ong } = input;
  await emailTaken(sql, ong.email);
  const uid = newId();
  const ongId = slugId(ong.name);
  const hash = await hashPassword(password);
  const now = nowIso();
  await tx(sql, async () => {
    await insert(sql, 'users', uid, {
      name: responsible, email: ong.email, phone: ong.phone, role: 'ong', ongId, active: true, createdAt: now,
    }, { password_hash: hash });
    await insert(sql, 'ongs', ongId, { ...ong, ownerUid: uid, status, featured: false, createdAt: now });
  });
  return { uid, ongId };
}

async function emailTaken(sql: import('../db').Sql, email: string) {
  const r = await sql.query('SELECT 1 FROM users WHERE email = $1', [email]);
  if (r.rowCount) throw new HttpError(409, 'Já existe uma conta com esse e-mail.');
}

export function authRoutes(app: App) {
  /** Sessão atual: usuário, perfil e ONG (se for o caso). */
  app.get('/auth/me', (c) =>
    db(c, async (sql) => {
      const u = await currentUser(c, sql);
      if (!u) return c.json({ profile: null, ong: null });
      const ong = u.role === 'ong' && u.ongId ? await selectOne<Ong>(sql, 'ongs', u.ongId) : null;
      return c.json({ profile: u, ong });
    }),
  );

  app.post('/auth/login', (c) =>
    db(c, async (sql) => {
      const { email, password } = await body(c, z.object({ email: emailSchema, password: z.string().min(1) }));
      const r = await sql.query('SELECT id, password_hash, active FROM users WHERE email = $1', [email]);
      const row = r.rows[0];
      // Mesmo erro para e-mail inexistente e senha errada.
      if (!row || !(await verifyPassword(password, row.password_hash))) throw new HttpError(401, 'E-mail ou senha incorretos.');
      if (!row.active) throw new HttpError(403, 'Sua conta está desativada. Fale com a equipe PetLink.');
      await startSession(c, sql, row.id);
      return c.json({ ok: true });
    }),
  );

  app.post('/auth/logout', (c) =>
    db(c, async (sql) => {
      await endSession(c, sql);
      return c.json({ ok: true });
    }),
  );

  app.post('/auth/signup', (c) =>
    db(c, async (sql) => {
      const input = await body(c, adopterSchema);
      await emailTaken(sql, input.email);
      const uid = newId();
      const hash = await hashPassword(input.password);
      await insert(sql, 'users', uid, {
        name: input.name, email: input.email, phone: input.phone, role: 'user', active: true, createdAt: nowIso(),
      }, { password_hash: hash });
      await startSession(c, sql, uid);
      return c.json({ uid });
    }),
  );

  /** Conta da ONG feita pela própria ONG: nasce pendente até o admin aprovar. */
  app.post('/auth/signup-ong', (c) =>
    db(c, async (sql) => {
      const input = await body(c, ongSignupSchema);
      const out = await createOngAccount(sql, input, 'pendente');
      await startSession(c, sql, out.uid);
      return c.json(out);
    }),
  );

  app.post('/auth/password', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      const { current, next } = await body(c, z.object({ current: z.string(), next: passwordSchema }));
      const r = await sql.query('SELECT password_hash FROM users WHERE id = $1', [u.uid]);
      if (!(await verifyPassword(current, r.rows[0].password_hash))) throw new HttpError(401, 'Senha atual incorreta.');
      await sql.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(next), u.uid]);
      // Derruba as outras sessões.
      await sql.query('DELETE FROM sessions WHERE user_id = $1', [u.uid]);
      await startSession(c, sql, u.uid);
      return c.json({ ok: true });
    }),
  );

  app.post('/auth/email', (c) =>
    db(c, async (sql) => {
      const u = await requireUser(c, sql);
      const { current, email } = await body(c, z.object({ current: z.string(), email: emailSchema }));
      const r = await sql.query('SELECT password_hash FROM users WHERE id = $1', [u.uid]);
      if (!(await verifyPassword(current, r.rows[0].password_hash))) throw new HttpError(401, 'Senha atual incorreta.');
      await emailTaken(sql, email);
      await patch(sql, 'users', u.uid, { email });
      return c.json({ ok: true });
    }),
  );

  // Sem serviço de e-mail configurado, a recuperação de senha é feita pela equipe.
  app.post('/auth/reset', () => {
    throw new HttpError(501, 'A recuperação por e-mail ainda não está disponível. Fale com a equipe PetLink pelo Contato.');
  });
}
