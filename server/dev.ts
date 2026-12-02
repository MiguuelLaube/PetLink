/** Servidor da API para desenvolvimento local (o Vite encaminha /api para cá). */
import { serve } from '@hono/node-server';
import { createApp, type Env } from './app';

// Lê .env.local (gerado pelo `neon deploy`) e .env, se existirem.
for (const f of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* arquivo não existe */
  }
}

const env: Env = { DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://petlink:petlink@127.0.0.1:5432/petlink' };
const app = createApp();
const port = Number(process.env.API_PORT ?? 8787);
serve({ fetch: (req) => app.fetch(req, env), port }, () => console.log(`API em http://127.0.0.1:${port}/api`));
