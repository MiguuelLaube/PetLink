import pg from 'pg';

export type Sql = Pick<pg.Client, 'query'>;

/** Colunas "de verdade" de cada tabela; o resto do objeto vai em `data` (jsonb). */
const TABLES = {
  users: { role: 'role', ongId: 'ong_id', active: 'active', email: 'email', createdAt: 'created_at' },
  ongs: { ownerUid: 'owner_uid', status: 'status', featured: 'featured', createdAt: 'created_at' },
  pets: { ongId: 'ong_id', status: 'status', statusPublicacao: 'status_publicacao', createdAt: 'created_at' },
  pet_history: { petId: 'pet_id', date: 'date' },
  solicitations: { petId: 'pet_id', ongId: 'ong_id', adopterUid: 'adopter_uid', status: 'status', createdAt: 'created_at' },
  foster_requests: { requesterUid: 'requester_uid', status: 'status', handledByOngId: 'handled_by_ong_id', createdAt: 'created_at' },
  notifications: { recipientUid: 'recipient_uid', read: 'read', createdAt: 'created_at' },
  inbox: { kind: 'kind', createdAt: 'created_at' },
} as const;
export type Table = keyof typeof TABLES;

type Obj = Record<string, unknown>;

/** Abre uma conexão por requisição (funciona no Node e nos Workers com nodejs_compat). */
export async function withDb<T>(url: string, fn: (sql: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    client.end().catch(() => undefined);
  }
}

/** Executa várias escritas juntas: ou tudo acontece, ou nada. */
export async function tx<T>(sql: Sql, fn: () => Promise<T>): Promise<T> {
  await sql.query('BEGIN');
  try {
    const out = await fn();
    await sql.query('COMMIT');
    return out;
  } catch (err) {
    await sql.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
}

const clean = (o: Obj) => JSON.parse(JSON.stringify(o)) as Obj; // remove undefined

function rowToObj<T>(row: { id: string; data: Obj }, idKey = 'id'): T {
  return { ...row.data, [idKey]: row.id } as T;
}

/** `extra`: colunas que não vão para o jsonb (ex.: password_hash). */
export async function insert(sql: Sql, table: Table, id: string, obj: Obj, extra: Obj = {}) {
  const data = clean(obj);
  delete data.id;
  delete data.uid;
  const map = TABLES[table] as Record<string, string>;
  const cols = ['id', 'data'];
  const vals: unknown[] = [id, data];
  for (const [k, col] of Object.entries(map)) {
    if (k in data) {
      cols.push(col);
      vals.push(data[k]);
    }
  }
  for (const [col, v] of Object.entries(extra)) {
    cols.push(col);
    vals.push(v);
  }
  const ph = vals.map((_, i) => `$${i + 1}`).join(', ');
  await sql.query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${ph})`, vals);
}

/** Mescla `patch` no objeto e mantém as colunas espelhadas em dia. */
export async function patch(sql: Sql, table: Table, id: string, patchObj: Obj) {
  const data = clean(patchObj);
  // null explícito precisa sobreviver ao clean (ex.: motivoRecusa: null)
  for (const [k, v] of Object.entries(patchObj)) if (v === null) data[k] = null;
  const map = TABLES[table] as Record<string, string>;
  const sets = ['data = data || $2::jsonb'];
  const vals: unknown[] = [id, data];
  for (const [k, col] of Object.entries(map)) {
    if (k in data) {
      vals.push(data[k]);
      sets.push(`${col} = $${vals.length}`);
    }
  }
  const r = await sql.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1`, vals);
  if (!r.rowCount) throw new HttpError(404, 'Registro não encontrado.');
}

export async function selectOne<T>(sql: Sql, table: Table, id: string, idKey = 'id'): Promise<T | null> {
  const r = await sql.query(`SELECT id, data FROM ${table} WHERE id = $1`, [id]);
  return r.rows[0] ? rowToObj<T>(r.rows[0], idKey) : null;
}

export async function selectMany<T>(sql: Sql, text: string, params: unknown[] = [], idKey = 'id'): Promise<T[]> {
  const r = await sql.query(text, params);
  return r.rows.map((row) => rowToObj<T>(row, idKey));
}

export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 501,
    message: string,
  ) {
    super(message);
  }
}

export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 20);
