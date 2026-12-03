/**
 * Popula o Postgres com dados de demonstração. APAGA todos os dados antes.
 * Uso local: `npm run db:migrate && npm run seed`.
 * Em um banco remoto (Neon) só roda com SEED_FORCE=1, e as senhas abaixo ficam valendo: troque-as depois.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { insert } from '../server/db';
import { hashPassword } from '../server/auth';
import { LOCAL_PASSWORD, USERS } from './seed-data/people';
import { ONGS } from './seed-data/ongs';
import { PETS } from './seed-data/pets';
import { NEWS, PARTNERS, STORIES } from './seed-data/content';

// Lê .env.local (gerado pelo `neon deploy`) e .env, se existirem.
for (const f of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* arquivo não existe */
  }
}
const url = process.env.DATABASE_URL ?? 'postgres://petlink:petlink@127.0.0.1:5432/petlink';
const isLocal = /@(127\.0\.0\.1|localhost)[:/]/.test(url);
if (!isLocal && process.env.SEED_FORCE !== '1') {
  console.error('Banco remoto: o seed apaga tudo. Rode com SEED_FORCE=1 se tiver certeza.');
  process.exit(1);
}

// No banco local, todos usam a senha de teste. Fora dele, uma senha forte gerada agora
// (ou SEED_PASSWORD, se definida), mostrada só no seu terminal.
const PASSWORD = isLocal
  ? LOCAL_PASSWORD
  : process.env.SEED_PASSWORD || `Pl${randomBytes(12).toString('base64url')}7a`;

const db = new pg.Client({ connectionString: url });
const iso = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
let histN = 0;
const hist = (petId: string, entry: Record<string, unknown>) => insert(db, 'pet_history', `h${++histN}`, { ...entry, petId });

async function main() {
  await db.connect();
  await db.query(
    'TRUNCATE users, sessions, ongs, pets, pet_history, solicitations, foster_requests, notifications, favorites, content, inbox, files CASCADE',
  );
  const uids: Record<string, string> = {};
  const hash = await hashPassword(PASSWORD);

  for (const u of USERS) {
    uids[u.key] = `u-${u.key}`;
    await insert(
      db,
      'users',
      uids[u.key],
      { name: u.name, email: u.email, phone: u.phone, role: u.role, ...('ongId' in u ? { ongId: u.ongId } : {}), active: true, createdAt: iso(-200) },
      { password_hash: hash },
    );
  }

  const ongById = new Map<string, (typeof ONGS)[number]>(ONGS.map((o) => [o.id, o]));
  for (const { owner, id, ...ong } of ONGS) {
    await insert(db, 'ongs', id, { ...ong, ownerUid: uids[owner], createdAt: iso(-365) });
  }

  for (const { id, ...pet } of PETS) {
    const ong = ongById.get(pet.ongId)!;
    const createdAt = `${pet.entryDate}T12:00:00.000Z`;
    await insert(db, 'pets', id, { ...pet, ongName: ong.name, motivoRecusa: null, createdAt, updatedAt: createdAt });
    await hist(id, { type: 'cadastro_ong', title: 'Cadastrado pela ONG', description: `${pet.name} foi resgatado(a) e cadastrado(a) pela ${ong.name}.`, actorName: ong.name, actorRole: 'ong', date: createdAt });
    if (pet.statusPublicacao === 'publicado') {
      await hist(id, { type: 'publicacao', title: 'Publicado no catálogo', description: 'A ficha foi revisada pela equipe PetLink e está visível para adoção.', actorName: 'Equipe PetLink', actorRole: 'admin', date: new Date(Date.parse(createdAt) + 86400000).toISOString() });
    }
  }

  const quest = {
    housingType: 'Casa com quintal', housingSafe: 'Sim', hasOtherPets: 'Uma gata castrada de 6 anos', hasChildrenOrElderly: 'Não',
    hoursAlone: 'De 4 a 8 horas', visitPreference: 'Fim de semana', notes: '', acceptTerms: true, lgpdConsent: true,
  };
  const ana = USERS.find((u) => u.key === 'adotante')!;
  const carla = USERS.find((u) => u.key === 'carla')!;
  const sols = [
    { id: 'sol-tomas-carla', pet: 'tomas', who: carla, uid: uids.carla, status: 'pending', created: -2 },
    { id: 'sol-thor-ana', pet: 'thor', who: ana, uid: uids.adotante, status: 'approved', created: -9 },
    { id: 'sol-amora-carla', pet: 'amora', who: carla, uid: uids.carla, status: 'completed', created: -40 },
  ];
  for (const s of sols) {
    const pet = PETS.find((p) => p.id === s.pet)!;
    const ong = ongById.get(pet.ongId)!;
    await insert(db, 'solicitations', s.id, {
      ...quest,
      requesterName: s.who.name, email: s.who.email, phone: s.who.phone,
      petId: pet.id, petName: pet.name, petImage: pet.mainImage, ongId: ong.id, ongName: ong.name,
      adopterUid: s.uid, status: s.status, createdAt: iso(s.created), updatedAt: iso(s.created + 1),
      ...(s.status !== 'pending' ? { ongContact: { phone: ong.phone, email: ong.email, address: `${ong.address}, ${ong.city} - ${ong.state}` } } : {}),
    });
    const first = s.who.name.split(' ')[0];
    await hist(pet.id, { type: 'solicitacao_adocao', title: 'Novo pedido de adoção', description: `${first} demonstrou interesse e enviou o questionário.`, actorName: first, actorRole: 'adotante', date: iso(s.created) });
    if (s.status === 'approved' || s.status === 'completed') {
      await hist(pet.id, { type: 'adocao_aprovada', title: 'Pedido aprovado', description: `A ONG aprovou o pedido de ${first}. Agora vem a entrevista, a visita e o termo.`, actorName: ong.name, actorRole: 'ong', date: iso(s.created + 1) });
    }
    if (s.status === 'completed') {
      await hist(pet.id, { type: 'adocao_concluida', title: 'Adoção concluída', description: `${pet.name} foi para o novo lar com ${first}.`, actorName: ong.name, actorRole: 'ong', date: iso(s.created + 7) });
    }
  }
  await insert(db, 'notifications', 'notif-thor', {
    recipientUid: uids.adotante, type: 'adoption_approved', title: 'Pedido aprovado: Thor',
    message: 'A SOS Focinhos aprovou seu pedido. O contato da ONG já está liberado em Minhas adoções.', relatedId: 'sol-thor-ana', read: false, createdAt: iso(-8),
  });

  await insert(db, 'foster_requests', 'foster-praca', {
    petName: 'Pretinha', species: 'Cachorro', size: 'Médio', city: 'São Paulo', state: 'SP',
    reason: 'Cachorra dócil aparece há uma semana na praça do bairro, magra e com uma ferida na pata traseira. Posso levar até a ONG.',
    phone: carla.phone, photoUrls: [], requesterUid: uids.carla, requesterName: carla.name, requesterEmail: carla.email,
    status: 'pending', createdAt: iso(-1), updatedAt: iso(-1),
  });

  for (const [kind, items] of [['partners', PARTNERS], ['news', NEWS], ['stories', STORIES]] as const) {
    for (const { id, ...data } of items) await db.query('INSERT INTO content (kind, id, data) VALUES ($1, $2, $3)', [kind, id, data]);
  }

  console.log(`Seed concluído: ${USERS.length} usuários, ${ONGS.length} ONGs, ${PETS.length} pets.`);
  console.log('');
  console.log('Logins (todos com a mesma senha):');
  for (const u of USERS) console.log(`  ${u.role.padEnd(5)}  ${u.email}`);
  console.log(`Senha: ${PASSWORD}`);
  if (!isLocal) console.log('Guarde essa senha. Troque-a em Minha conta › Dados e segurança.');
}

main().then(() => db.end()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
