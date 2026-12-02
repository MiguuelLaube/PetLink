/**
 * Permissões da API (o que antes eram as Security Rules).
 * Precisa do Postgres local com `npm run db:migrate`; o teste roda o seed antes.
 */
import { execSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';

const env = { DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://petlink:petlink@127.0.0.1:5432/petlink' };
const app = createApp();
const PASSWORD = 'PetLink@2026';

async function call(path: string, opts: { method?: string; json?: unknown; cookie?: string; csrf?: boolean } = {}) {
  const method = opts.method ?? (opts.json !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (method !== 'GET' && opts.csrf !== false) headers['x-petlink'] = '1';
  const res = await app.fetch(
    new Request(`http://localhost/api${path}`, { method, headers, body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined }),
    env,
  );
  return { status: res.status, body: await res.json().catch(() => null), setCookie: res.headers.get('set-cookie') };
}

async function login(email: string) {
  const r = await call('/auth/login', { json: { email, password: PASSWORD } });
  expect(r.status).toBe(200);
  return r.setCookie!.split(';')[0];
}

let adopter = '';
let carla = '';
let ong = '';
let ong2 = '';
let admin = '';

beforeAll(async () => {
  execSync('npx tsx scripts/seed.ts', { stdio: 'ignore' });
  [adopter, carla, ong, ong2, admin] = await Promise.all(
    ['adotante', 'carla', 'ong', 'ong2', 'admin'].map((u) => login(`${u}@petlink.local`)),
  );
}, 60_000);

describe('visitante', () => {
  it('vê só pets publicados', async () => {
    const r = await call('/pets');
    expect(r.body.every((p: { statusPublicacao: string }) => p.statusPublicacao === 'publicado')).toBe(true);
  });

  it('não abre pet em análise pela URL', async () => {
    const all = await call('/admin/pets', { cookie: admin });
    const hidden = all.body.find((p: { statusPublicacao: string }) => p.statusPublicacao === 'em_analise');
    expect((await call(`/pets/${hidden.id}`)).status).toBe(404);
    expect((await call(`/pets/${hidden.id}`, { cookie: ong })).status).not.toBe(500);
  });

  it('não vê ONG pendente nem rotas de admin', async () => {
    expect((await call('/ongs/lar-das-patinhas')).status).toBe(404);
    expect((await call('/admin/users')).status).toBe(401);
  });

  it('escrita sem o cabeçalho anti-CSRF é recusada', async () => {
    expect((await call('/auth/login', { json: { email: 'x@y.z', password: 'a' }, csrf: false })).status).toBe(403);
  });
});

describe('adotante', () => {
  it('não muda o próprio papel', async () => {
    await call('/me', { method: 'PATCH', json: { name: 'Ana Teste', role: 'admin' }, cookie: adopter });
    const me = await call('/auth/me', { cookie: adopter });
    expect(me.body.profile.role).toBe('user');
    expect((await call('/admin/users', { cookie: adopter })).status).toBe(403);
  });

  it('só lista os próprios pedidos', async () => {
    const mine = await call('/me/solicitations', { cookie: adopter });
    expect(mine.body.length).toBeGreaterThan(0);
    const me = await call('/auth/me', { cookie: adopter });
    expect(mine.body.every((s: { adopterUid: string }) => s.adopterUid === me.body.profile.uid)).toBe(true);
  });

  it('não cancela pedido de outra pessoa', async () => {
    const carlaSols = await call('/me/solicitations', { cookie: carla });
    const open = carlaSols.body.find((s: { status: string }) => s.status === 'pending');
    expect((await call(`/solicitations/${open.id}/cancel`, { method: 'POST', cookie: adopter })).status).toBe(404);
  });

  it('não aprova pedidos nem cadastra pets', async () => {
    const carlaSols = await call('/me/solicitations', { cookie: carla });
    expect((await call(`/solicitations/${carlaSols.body[0].id}/approve`, { method: 'POST', cookie: adopter })).status).toBe(403);
    expect((await call('/ong/pets', { json: { input: {} }, cookie: adopter })).status).toBe(403);
  });
});

describe('ONG', () => {
  it('não edita pet de outra ONG', async () => {
    const pets = await call('/ongs/amigos-de-patas/pets');
    const r = await call(`/ong/pets/${pets.body[0].id}/status`, { method: 'PATCH', json: { status: 'Adotado' }, cookie: ong2 });
    expect(r.status).toBe(404);
  });

  it('não publica o próprio pet', async () => {
    const pets = await call('/ongs/amigos-de-patas/pets?all=1', { cookie: ong });
    const r = await call(`/admin/pets/${pets.body[0].id}/review`, { json: { decision: 'publicado' }, cookie: ong });
    expect(r.status).toBe(403);
  });

  it('não vê pedidos de outra ONG', async () => {
    const mine = await call('/ong/solicitations', { cookie: ong2 });
    expect(mine.body.every((s: { ongId: string }) => s.ongId !== 'amigos-de-patas')).toBe(true);
  });
});

describe('admin', () => {
  it('publica um pet em análise', async () => {
    const all = await call('/admin/pets', { cookie: admin });
    const pet = all.body.find((p: { statusPublicacao: string }) => p.statusPublicacao === 'em_analise');
    expect((await call(`/admin/pets/${pet.id}/review`, { json: { decision: 'publicado' }, cookie: admin })).status).toBe(200);
    expect((await call(`/pets/${pet.id}`)).status).toBe(200);
  });

  it('conta desativada perde a sessão', async () => {
    const me = await call('/auth/me', { cookie: carla });
    await call(`/admin/users/${me.body.profile.uid}`, { method: 'PATCH', json: { active: false }, cookie: admin });
    expect((await call('/auth/me', { cookie: carla })).body.profile).toBeNull();
    expect((await call('/auth/login', { json: { email: 'carla@petlink.local', password: PASSWORD } })).status).toBe(403);
  });
});
