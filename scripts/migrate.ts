/** Cria as tabelas no Postgres (Neon ou local). Uso: DATABASE_URL=... npm run db:migrate */
import { readFileSync } from 'node:fs';
import pg from 'pg';

// Lê .env.local (gerado pelo `neon deploy`) e .env, se existirem.
for (const f of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* arquivo não existe */
  }
}

const url = process.env.DATABASE_URL ?? 'postgres://petlink:petlink@127.0.0.1:5432/petlink';
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
await client.end();
console.log('Tabelas prontas.');
