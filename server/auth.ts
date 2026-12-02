import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HttpError, type Sql } from './db';
import type { Role, UserProfile } from '../src/schemas';

const COOKIE = 'pl_session';
const SESSION_DAYS = 30;
const ITER = 100_000; // limite do PBKDF2 nos Workers

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITER))}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [, iter, salt, hash] = stored.split('$');
  const got = new Uint8Array(await pbkdf2(password, unb64(salt), Number(iter)));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

async function sha256(s: string) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

export async function startSession(c: Context, sql: Sql, userId: string) {
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  await sql.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [await sha256(token), userId, expires]);
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    expires,
  });
}

export async function endSession(c: Context, sql: Sql) {
  const token = getCookie(c, COOKIE);
  if (token) await sql.query('DELETE FROM sessions WHERE token_hash = $1', [await sha256(token)]);
  deleteCookie(c, COOKIE, { path: '/' });
}

export interface SessionUser extends UserProfile {
  uid: string;
  role: Role;
}

/** Usuário da sessão, ou null. Contas desativadas não contam como logadas. */
export async function currentUser(c: Context, sql: Sql): Promise<SessionUser | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const r = await sql.query(
    `SELECT u.id, u.data, u.role, u.ong_id, u.active, u.email FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [await sha256(token)],
  );
  const row = r.rows[0];
  if (!row || !row.active) return null;
  return { ...row.data, uid: row.id, role: row.role, ongId: row.ong_id ?? undefined, active: row.active, email: row.email };
}

export async function requireUser(c: Context, sql: Sql, ...roles: Role[]): Promise<SessionUser> {
  const u = await currentUser(c, sql);
  if (!u) throw new HttpError(401, 'Entre na sua conta para continuar.');
  if (roles.length && !roles.includes(u.role)) throw new HttpError(403, 'Você não tem permissão para essa ação.');
  return u;
}

/** ONG logada; `approved` exige que a ONG já tenha sido aprovada pelo admin. */
export async function requireOng(c: Context, sql: Sql, approved = false) {
  const u = await requireUser(c, sql, 'ong');
  const r = await sql.query('SELECT id, data, status FROM ongs WHERE id = $1 AND owner_uid = $2', [u.ongId, u.uid]);
  if (!r.rows[0]) throw new HttpError(403, 'ONG não encontrada para esta conta.');
  if (approved && r.rows[0].status !== 'aprovada') throw new HttpError(403, 'Sua ONG ainda aguarda aprovação.');
  return { user: u, ong: { ...r.rows[0].data, id: r.rows[0].id, status: r.rows[0].status } as import('../src/schemas').Ong };
}
