/**
 * Testa todas as funções da API de ponta a ponta (cada rota, com o perfil certo).
 * Precisa do Postgres local com `npm run db:migrate`; o teste roda o seed antes.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { petInputSchema } from '../src/schemas';

const env = { DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://petlink:petlink@127.0.0.1:5432/petlink' };
const app = createApp();
const PASSWORD = 'PetLink@2026';

type Res = { status: number; body: any; cookie: string | null };
async function call(path: string, opts: { method?: string; json?: unknown; form?: FormData; cookie?: string } = {}): Promise<Res> {
  const method = opts.method ?? (opts.json !== undefined || opts.form ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  if (opts.json !== undefined) headers['content-type'] = 'application/json';
  if (opts.cookie) headers.cookie = opts.cookie;
  if (method !== 'GET') headers['x-petlink'] = '1';
  const res = await app.fetch(
    new Request(`http://localhost/api${path}`, {
      method,
      headers,
      body: opts.form ?? (opts.json !== undefined ? JSON.stringify(opts.json) : undefined),
    }),
    env,
  );
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* binário */
  }
  return { status: res.status, body, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? null };
}
const ok = (r: Res) => {
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const login = async (email: string, password = PASSWORD) => {
  const r = await call('/auth/login', { json: { email, password } });
  ok(r);
  return r.cookie!;
};

let admin = '';
let ong = '';

beforeAll(async () => {
  execSync('npx tsx scripts/seed.ts', { stdio: 'ignore' });
  admin = await login('admin@petlink.local');
  ong = await login('ong@petlink.local');
  // Usa um pet do seed como base de um formulário válido.
  const base = ok(await call('/pets'))[0];
  PET_INPUT = { ...petInputSchema.parse(base), name: 'Fubá', age: '3 meses' };
}, 60_000);

let PET_INPUT: Record<string, unknown> = {};

describe('conteúdo público', () => {
  it('lista pets, ONGs, parceiros, notícias e histórias', async () => {
    expect(ok(await call('/pets')).length).toBeGreaterThan(5);
    expect(ok(await call('/ongs')).length).toBe(3);
    for (const k of ['partners', 'news', 'stories']) expect(ok(await call(`/content/${k}`)).length).toBeGreaterThan(0);
    const news = ok(await call('/content/news'));
    expect(ok(await call(`/content/news/${news[0].id}`)).title).toBe(news[0].title);
    const pet = ok(await call('/pets'))[0];
    expect(ok(await call(`/pets/${pet.id}`)).name).toBe(pet.name);
    expect(ok(await call(`/pets/${pet.id}/history`)).length).toBeGreaterThan(0);
    expect(ok(await call(`/ongs/${pet.ongId}`)).id).toBe(pet.ongId);
    expect(ok(await call(`/ongs/${pet.ongId}/pets`)).length).toBeGreaterThan(0);
  });

  it('doação, patrocínio e contato chegam na caixa do admin', async () => {
    ok(await call('/donations', { json: { amount: 25, frequency: 'unica', name: 'Teste', email: '' } }));
    ok(await call('/sponsor-leads', { json: { name: 'Empresa X', email: 'x@empresa.com', message: 'Queremos patrocinar a feira.' } }));
    ok(await call('/contact', { json: { name: 'Fulano', email: 'f@x.com', message: 'Mensagem de teste do contato.' } }));
    expect(ok(await call('/admin/inbox/donations', { cookie: admin }))[0].amount).toBe(25);
    expect(ok(await call('/admin/inbox/sponsorLeads', { cookie: admin }))[0].name).toBe('Empresa X');
    expect(ok(await call('/admin/inbox/contactMessages', { cookie: admin }))[0].name).toBe('Fulano');
    expect((await call('/donations', { json: { amount: 1, frequency: 'unica' } })).status).toBe(400);
  });
});

describe('conta do adotante', () => {
  let me = '';
  it('cadastro, perfil, troca de senha e de e-mail', async () => {
    const r = await call('/auth/signup', { json: { name: 'Bruno Teste', email: 'bruno@teste.com', phone: '(11) 91234-5678', password: 'Senha1234' } });
    ok(r);
    me = r.cookie!;
    expect(ok(await call('/auth/me', { cookie: me })).profile.role).toBe('user');
    expect((await call('/auth/signup', { json: { name: 'Outro', email: 'bruno@teste.com', phone: '(11) 91234-5678', password: 'Senha1234' } })).status).toBe(409);
    ok(await call('/me', { method: 'PATCH', json: { name: 'Bruno Silva' }, cookie: me }));
    expect((await call('/auth/password', { json: { current: 'errada', next: 'Nova12345' }, cookie: me })).status).toBe(401);
    const pw = await call('/auth/password', { json: { current: 'Senha1234', next: 'Nova12345' }, cookie: me });
    ok(pw);
    me = pw.cookie!;
    ok(await call('/auth/email', { json: { current: 'Nova12345', email: 'bruno2@teste.com' }, cookie: me }));
    me = await login('bruno2@teste.com', 'Nova12345');
    expect(ok(await call('/auth/me', { cookie: me })).profile.name).toBe('Bruno Silva');
    expect((await call('/auth/reset', { json: { email: 'bruno2@teste.com' } })).status).toBe(501);
  });

  it('favoritos', async () => {
    const pets = ok(await call('/pets'));
    ok(await call(`/me/favorites/${pets[0].id}`, { method: 'PUT', cookie: me }));
    ok(await call('/me/favorites/merge', { json: { ids: [pets[1].id] }, cookie: me }));
    expect(ok(await call('/me/favorites', { cookie: me })).sort()).toEqual([pets[0].id, pets[1].id].sort());
    ok(await call(`/me/favorites/${pets[0].id}`, { method: 'DELETE', cookie: me }));
    expect(ok(await call('/me/favorites', { cookie: me }))).toEqual([pets[1].id]);
  });

  it('logout encerra a sessão', async () => {
    const tmp = await login('bruno2@teste.com', 'Nova12345');
    ok(await call('/auth/logout', { method: 'POST', cookie: tmp }));
    expect(ok(await call('/auth/me', { cookie: tmp })).profile).toBeNull();
  });
});

describe('adoção completa', () => {
  it('pedido → análise → aprovação → conclusão, com outro pedido encerrado e notificações', async () => {
    const pets = ok(await call('/ongs/amigos-de-patas/pets'));
    const pet = pets.find((p: any) => p.status === 'Disponível');
    const form = (name: string, email: string) => ({
      requesterName: name, email, phone: '(11) 95555-1111', housingType: 'Apartamento', housingSafe: 'Sim',
      hasOtherPets: 'Não', hasChildrenOrElderly: 'Não', hoursAlone: 'Menos de 4 horas', visitPreference: 'Manhã',
      notes: '', acceptTerms: true, lgpdConsent: true,
    });
    const a = await login('adotante@petlink.local');
    const b = await login('carla@petlink.local');
    const solA = ok(await call('/solicitations', { json: { petId: pet.id, form: form('Ana Souza', 'adotante@petlink.local') }, cookie: a })).id;
    expect((await call('/solicitations', { json: { petId: pet.id, form: form('Ana Souza', 'adotante@petlink.local') }, cookie: a })).status).toBe(409);
    const solB = ok(await call('/solicitations', { json: { petId: pet.id, form: form('Carla Mendes', 'carla@petlink.local') }, cookie: b })).id;

    expect(ok(await call('/ong/solicitations', { cookie: ong })).some((s: any) => s.id === solA)).toBe(true);
    ok(await call(`/solicitations/${solA}/review`, { method: 'POST', cookie: ong }));
    ok(await call(`/solicitations/${solA}/approve`, { method: 'POST', cookie: ong }));
    expect(ok(await call(`/pets/${pet.id}`)).status).toBe('Em Processo');
    const mine = ok(await call('/me/solicitations', { cookie: a })).find((s: any) => s.id === solA);
    expect(mine.ongContact.email).toBeTruthy();

    ok(await call(`/solicitations/${solA}/complete`, { method: 'POST', cookie: ong }));
    expect(ok(await call(`/pets/${pet.id}`)).status).toBe('Adotado');
    const other = ok(await call('/me/solicitations', { cookie: b })).find((s: any) => s.id === solB);
    expect(other.status).toBe('rejected');
    const hist = ok(await call(`/pets/${pet.id}/history`)).map((h: any) => h.type);
    expect(hist).toEqual(expect.arrayContaining(['solicitacao_adocao', 'adocao_aprovada', 'adocao_concluida']));

    const notifs = ok(await call('/me/notifications', { cookie: a }));
    expect(notifs.map((n: any) => n.type)).toEqual(expect.arrayContaining(['adoption_approved', 'adoption_completed']));
    ok(await call(`/me/notifications/${notifs[0].id}/read`, { method: 'POST', cookie: a }));
    expect(ok(await call('/me/notifications', { cookie: a }))[0].read).toBe(true);
  });

  it('recusa com motivo e cancelamento pelo adotante', async () => {
    const pet = ok(await call('/ongs/amigos-de-patas/pets')).find((p: any) => p.status === 'Disponível');
    const a = await login('adotante@petlink.local');
    const form = {
      requesterName: 'Ana Souza', email: 'adotante@petlink.local', phone: '(11) 95555-1111', housingType: 'Apartamento',
      housingSafe: 'Sim', hasOtherPets: 'Não', hasChildrenOrElderly: 'Não', hoursAlone: 'Menos de 4 horas',
      visitPreference: 'Manhã', notes: '', acceptTerms: true, lgpdConsent: true,
    };
    const s1 = ok(await call('/solicitations', { json: { petId: pet.id, form }, cookie: a })).id;
    ok(await call(`/solicitations/${s1}/reject`, { json: { reason: 'Perfil não combina com o pet.' }, cookie: ong }));
    const s2 = ok(await call('/solicitations', { json: { petId: pet.id, form }, cookie: a })).id;
    ok(await call(`/solicitations/${s2}/approve`, { method: 'POST', cookie: ong }));
    ok(await call(`/solicitations/${s2}/cancel`, { method: 'POST', cookie: a }));
    expect(ok(await call(`/pets/${pet.id}`)).status).toBe('Disponível');
  });
});

describe('painel da ONG', () => {
  it('ONG aprovada publica o pet direto; edita, muda status e exclui', async () => {
    const id = ok(await call('/ong/pets', { json: { input: PET_INPUT }, cookie: ong })).id;
    const pub = ok(await call(`/pets/${id}`));
    expect(pub.statusPublicacao).toBe('publicado');
    expect(ok(await call('/pets')).some((p: any) => p.id === id)).toBe(true);
    ok(await call(`/ong/pets/${id}`, { method: 'PUT', json: { input: { ...PET_INPUT, age: '4 meses' } }, cookie: ong }));
    const edited = ok(await call(`/pets/${id}`));
    expect([edited.age, edited.statusPublicacao]).toEqual(['4 meses', 'publicado']);
    ok(await call(`/ong/pets/${id}/status`, { method: 'PATCH', json: { status: 'Em Processo' }, cookie: ong }));
    ok(await call(`/pets/${id}`, { method: 'DELETE', cookie: ong }));
    expect((await call(`/pets/${id}`, { cookie: admin })).status).toBe(404);
  });

  it('admin oculta um pet; a edição da ONG volta para revisão e o admin republica', async () => {
    const id = ok(await call('/ong/pets', { json: { input: PET_INPUT }, cookie: ong })).id;
    ok(await call(`/admin/pets/${id}/review`, { json: { decision: 'recusado', reason: 'Foto escura' }, cookie: admin }));
    expect((await call(`/pets/${id}`)).status).toBe(404);
    expect(ok(await call(`/pets/${id}`, { cookie: ong })).motivoRecusa).toBe('Foto escura');
    ok(await call(`/ong/pets/${id}`, { method: 'PUT', json: { input: PET_INPUT }, cookie: ong }));
    expect(ok(await call(`/pets/${id}`, { cookie: ong })).statusPublicacao).toBe('em_analise');
    expect((await call(`/pets/${id}`)).status).toBe(404);
    ok(await call(`/admin/pets/${id}/review`, { json: { decision: 'publicado' }, cookie: admin }));
    expect(ok(await call(`/pets/${id}`)).statusPublicacao).toBe('publicado');
  });

  it('admin não cadastra nem edita pets', async () => {
    expect((await call('/ong/pets', { json: { input: PET_INPUT }, cookie: admin })).status).toBe(403);
    const pet = ok(await call('/pets'))[0];
    expect((await call(`/ong/pets/${pet.id}`, { method: 'PUT', json: { input: PET_INPUT }, cookie: admin })).status).toBe(403);
    expect((await call(`/ong/pets/${pet.id}/status`, { method: 'PATCH', json: { status: 'Adotado' }, cookie: admin })).status).toBe(403);
  });

  it('edita o perfil da ONG', async () => {
    const cur = ok(await call('/ongs/amigos-de-patas'));
    const { id: _i, cnpj: _c, ownerUid: _o, status: _s, featured: _f, createdAt: _d, motivoRecusa: _m, ...profile } = cur;
    ok(await call('/ong/profile', { method: 'PUT', json: { ...profile, city: 'Campinas' }, cookie: ong }));
    expect(ok(await call('/ongs/amigos-de-patas')).city).toBe('Campinas');
  });

  it('envia foto e a foto abre pela URL', async () => {
    const form = new FormData();
    form.append('file', new File([readFileSync('e2e/foto-teste.png')], 'foto.png', { type: 'image/png' }));
    const url: string = ok(await call('/files?folder=pets', { form, cookie: ong })).url;
    const img = await call(url.replace(/^.*\/api/, ''));
    expect(img.status).toBe(200);
    const fake = new FormData();
    fake.append('file', new File(['<script>alert(1)</script>'], 'x.png', { type: 'image/png' }));
    expect((await call('/files?folder=pets', { form: fake, cookie: ong })).status).toBe(400);
  });
});

describe('lar temporário', () => {
  it('relato → ONG aceita → vira pet; outra recusa com motivo', async () => {
    const u = await login('adotante@petlink.local');
    const input = { petName: 'Mel', species: 'Gato', size: 'Pequeno', city: 'São Paulo', state: 'SP', reason: 'Gatinha abandonada na porta do prédio, parece saudável.', phone: '(11) 95555-1111', consent: true };
    const id = ok(await call('/foster', { json: { input, photoUrls: [] }, cookie: u })).id;
    const id2 = ok(await call('/foster', { json: { input: { ...input, petName: 'Tico' }, photoUrls: [] }, cookie: u })).id;
    expect(ok(await call('/ong/foster', { cookie: ong })).some((f: any) => f.id === id)).toBe(true);
    ok(await call(`/foster/${id}/accept`, { method: 'POST', cookie: ong }));
    ok(await call(`/foster/${id2}/decline`, { json: { reason: 'Sem vagas no momento.' }, cookie: ong }));
    const mine = ok(await call('/me/foster', { cookie: u }));
    expect(mine.find((f: any) => f.id === id).ongContact).toBeTruthy();
    expect(mine.find((f: any) => f.id === id2).status).toBe('declined');
    const petId = ok(await call('/ong/pets', { json: { input: { ...PET_INPUT, name: 'Mel', species: 'Gato' }, originFosterId: id }, cookie: ong })).id;
    expect(ok(await call('/me/foster', { cookie: u })).find((f: any) => f.id === id).promotedToPetId).toBe(petId);
  });
});

describe('cadastro de ONG e admin', () => {
  it('ONG nova nasce pendente; admin aprova, destaca e recusa', async () => {
    const r = await call('/auth/signup-ong', {
      json: {
        name: 'Patinhas do Sul', cnpj: '11.222.333/0001-81', email: 'sul@ong.org', phone: '(51) 99999-0000',
        address: 'Rua das Flores, 100', city: 'Porto Alegre', state: 'RS',
        description: 'Resgatamos e cuidamos de animais abandonados na região sul há 10 anos.', logoUrl: '',
        responsible: 'Paula Teste', password: 'Senha1234',
      },
    });
    const { ongId } = ok(r);
    expect((await call(`/ongs/${ongId}`)).status).toBe(404);
    expect(ok(await call(`/ongs/${ongId}`, { cookie: r.cookie! })).status).toBe('pendente');
    ok(await call(`/admin/ongs/${ongId}`, { method: 'PATCH', json: { status: 'aprovada' }, cookie: admin }));
    ok(await call(`/admin/ongs/${ongId}`, { method: 'PATCH', json: { featured: true }, cookie: admin }));
    expect(ok(await call('/ongs')).find((o: any) => o.id === ongId).featured).toBe(true);
    ok(await call(`/admin/ongs/${ongId}`, { method: 'PATCH', json: { status: 'recusada', motivoRecusa: 'Documentação' }, cookie: admin }));
    expect(ok(await call('/admin/ongs', { cookie: admin })).find((o: any) => o.id === ongId).motivoRecusa).toBe('Documentação');
  });

  it('admin cria a conta da ONG; ela entra e publica pets na hora', async () => {
    const created = ok(
      await call('/admin/ongs', {
        cookie: admin,
        json: {
          name: 'Amor de Bicho', cnpj: '11.444.777/0001-61', email: 'contato@amordebicho.org', phone: '(31) 98888-7777',
          address: 'Av. Central, 500', city: 'Belo Horizonte', state: 'MG',
          description: 'ONG de proteção animal com abrigo próprio e feiras mensais de adoção.', logoUrl: '',
          responsible: 'Lucas Teste', password: 'Ong12345',
        },
      }),
    );
    expect(ok(await call(`/ongs/${created.ongId}`)).status).toBe('aprovada');
    expect((await call('/admin/ongs', { cookie: ong, json: {} })).status).toBe(403);
    expect((await call('/admin/ongs', { cookie: admin, json: { name: 'x' } })).status).toBe(400);
    const nova = await login('contato@amordebicho.org', 'Ong12345');
    const me = ok(await call('/auth/me', { cookie: nova }));
    expect([me.profile.role, me.ong.id]).toEqual(['ong', created.ongId]);
    const petId = ok(await call('/ong/pets', { json: { input: { ...PET_INPUT, name: 'Paçoca' } }, cookie: nova })).id;
    expect(ok(await call(`/pets/${petId}`)).ongId).toBe(created.ongId);
    expect((await call('/admin/ongs', { cookie: admin, json: { ...created, name: 'Outra', cnpj: '11.444.777/0001-61', email: 'contato@amordebicho.org', phone: '(31) 98888-7777', address: 'Av. Central, 500', city: 'BH', state: 'MG', description: 'Descrição com mais de trinta caracteres para passar.', responsible: 'Fulano', password: 'Ong12345' } })).status).toBe(409);
  });

  it('ONG pendente: pets esperam; ao aprovar a ONG eles entram; ao suspender, saem do catálogo', async () => {
    const r = await call('/auth/signup-ong', {
      json: {
        name: 'Focinhos Felizes', cnpj: '11.222.333/0001-81', email: 'focinhos@ong.org', phone: '(51) 99999-1111',
        address: 'Rua das Acácias, 10', city: 'Pelotas', state: 'RS',
        description: 'Grupo de voluntários que resgata cães e gatos de rua na cidade.', logoUrl: '',
        responsible: 'Rita Teste', password: 'Senha1234',
      },
    });
    const { ongId } = ok(r);
    const petId = ok(await call('/ong/pets', { json: { input: { ...PET_INPUT, name: 'Nina' } }, cookie: r.cookie! })).id;
    expect(ok(await call(`/pets/${petId}`, { cookie: r.cookie! })).statusPublicacao).toBe('em_analise');
    expect((await call(`/pets/${petId}`)).status).toBe(404);
    ok(await call(`/admin/ongs/${ongId}`, { method: 'PATCH', json: { status: 'aprovada' }, cookie: admin }));
    expect(ok(await call(`/pets/${petId}`)).statusPublicacao).toBe('publicado');
    ok(await call(`/admin/ongs/${ongId}`, { method: 'PATCH', json: { status: 'recusada', motivoRecusa: 'Suspensa' }, cookie: admin }));
    expect((await call(`/pets/${petId}`)).status).toBe(404);
    expect(ok(await call('/pets')).some((p: any) => p.id === petId)).toBe(false);
  });

  it('usuários, pets, pedidos e conteúdo', async () => {
    expect(ok(await call('/admin/users', { cookie: admin })).length).toBeGreaterThan(5);
    expect(ok(await call('/admin/pets', { cookie: admin })).length).toBeGreaterThan(10);
    expect(ok(await call('/admin/solicitations', { cookie: admin })).length).toBeGreaterThan(0);
    const news = { title: 'Feira de adoção', date: '2026-12-10', tag: 'Evento', excerpt: 'Venha conhecer nossos pets.', body: 'Feira no parque com dezenas de animais para adoção responsável.', image: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=800' };
    const id = ok(await call('/admin/content/news', { method: 'PUT', json: news, cookie: admin })).id;
    expect(ok(await call(`/content/news/${id}`)).title).toBe('Feira de adoção');
    ok(await call(`/admin/content/news/${id}`, { method: 'PUT', json: { ...news, title: 'Feira de adoção 2' }, cookie: admin }));
    expect(ok(await call(`/content/news/${id}`)).title).toBe('Feira de adoção 2');
    ok(await call(`/admin/content/news/${id}`, { method: 'DELETE', cookie: admin }));
    expect((await call(`/content/news/${id}`)).status).toBe(404);
  });
});
