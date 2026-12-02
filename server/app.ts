import { Hono, type Context } from 'hono';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { HttpError, withDb, type Sql } from './db';
import { authRoutes } from './routes/auth';
import { meRoutes } from './routes/me';
import { petRoutes } from './routes/pets';
import { ongRoutes } from './routes/ongs';
import { solicitationRoutes } from './routes/solicitations';
import { fosterRoutes } from './routes/foster';
import { contentRoutes } from './routes/content';
import { adminRoutes } from './routes/admin';
import { fileRoutes } from './routes/files';

/** Binding do R2 (opcional). Sem ele, as fotos ficam no Postgres. */
interface R2Like {
  put(key: string, value: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
}

export interface Env {
  DATABASE_URL: string;
  PHOTOS?: R2Like;
}

export type App = Hono<{ Bindings: Env }>;
export type Ctx = Context<{ Bindings: Env }>;

/** Abre o banco para a requisição. */
export const db = <T>(c: Ctx, fn: (sql: Sql) => Promise<T>) => {
  if (!c.env.DATABASE_URL) throw new HttpError(500, 'DATABASE_URL não configurada no servidor.');
  return withDb(c.env.DATABASE_URL, fn);
};

/** Lê e valida o corpo JSON com um schema zod. */
export async function body<S extends ZodTypeAny>(c: Ctx, schema: S): Promise<z.output<S>> {
  const raw = await c.req.json().catch(() => {
    throw new HttpError(400, 'Corpo da requisição inválido.');
  });
  return schema.parse(raw);
}

export function createApp() {
  const app: App = new Hono<{ Bindings: Env }>().basePath('/api');

  // Proteção contra CSRF: toda escrita precisa deste cabeçalho, que um site de fora não consegue mandar sem CORS.
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('x-petlink') !== '1') {
      return c.json({ error: 'Requisição recusada.' }, 403);
    }
    await next();
    if (c.req.method === 'GET' && !c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
  });

  authRoutes(app);
  meRoutes(app);
  petRoutes(app);
  ongRoutes(app);
  solicitationRoutes(app);
  fosterRoutes(app);
  contentRoutes(app);
  adminRoutes(app);
  fileRoutes(app);

  app.notFound((c) => c.json({ error: 'Rota não encontrada.' }, 404));
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    if (err instanceof ZodError) return c.json({ error: err.issues[0]?.message ?? 'Dados inválidos.' }, 400);
    if ((err as { code?: string }).code === '23505') return c.json({ error: 'Esse registro já existe.' }, 409);
    console.error(err);
    return c.json({ error: 'Algo deu errado no servidor. Tente de novo.' }, 500);
  });
  return app;
}
