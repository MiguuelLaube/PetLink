# ARCHITECTURE.md — PetLink

## Visão geral
O PetLink é uma SPA em React 19, TypeScript e Vite, publicada num **Cloudflare Worker** com arquivos estáticos. A API fica no mesmo Worker (`server/worker.ts` → `server/app.ts`, com Hono; só `/api/*` passa por ele), e o banco é um **Postgres no Neon**. Toda permissão é checada na API: o navegador nunca fala direto com o banco.

```
Navegador ──► React Router (rotas lazy)
                 │
                 ├─ components/ (só UI)
                 ├─ features/<domínio>/ (páginas + hooks TanStack Query)
                 │        │
                 │        ▼
                 └─ services/ ──fetch /api──► Worker (Hono, server/)
                                                 │  sessão + checagem de perfil
                                                 ▼
                                          Postgres (Neon)   R2 (fotos, opcional)
```

## Perfis
| Perfil | `users/{uid}.role` | Como nasce |
|---|---|---|
| Adotante | `user` | cadastro em `/cadastro` |
| ONG | `ong` | cadastro em `/cadastro-ong`: cria `users` com `role: 'ong'` e `ongs/{id}` com `status: 'pendente'`. Ou o admin cria a conta em `/admin` › ONGs › Nova ONG (`POST /api/admin/ongs`), já com `status: 'aprovada'`. Os pets de uma ONG só aparecem no catálogo enquanto ela está aprovada. |
| Admin | `admin` | criado pelo seed ou promovido por SQL no Neon. Nenhuma rota deixa o usuário se tornar admin. |

O papel é decidido pela rota de cadastro (`/auth/signup` cria `user`; `/auth/signup-ong` cria `ong` com a ONG `pendente`, na mesma transação). O corpo da requisição nunca define o papel.

**Sessão:** cookie `pl_session` (`httpOnly`, `SameSite=Lax`, `Secure` em HTTPS) com um token aleatório; no banco fica só o hash SHA-256 dele (tabela `sessions`, 30 dias). Senhas com PBKDF2-SHA256 (100 mil iterações, sal por usuário). Toda escrita exige o cabeçalho `x-petlink: 1`, que um site de fora não consegue enviar sem CORS (proteção CSRF). Desativar uma conta apaga as sessões dela.

## Rotas
| Rota | Página | Guard |
|---|---|---|
| `/` | Home | — |
| `/adocao`, `/adocao/:id` | Catálogo e ficha | — |
| `/ongs`, `/ongs/:id` | Diretório e perfil | — |
| `/lar-temporario` | Relato de resgate | o envio exige login |
| `/doar` | Doação simulada | — |
| `/sobre`, `/contato`, `/faq`, `/noticias/:id` | Institucionais | — |
| `/entrar`, `/cadastro`, `/cadastro-ong` | Autenticação | só deslogado |
| `/minha-conta` | Portal do adotante | `user` |
| `/ong/painel` | Painel da ONG | `ong` |
| `/admin` | Painel administrativo | `admin` |
| `*` | 404 | — |

As abas internas dos painéis ficam na URL (`?aba=candidatos`), então qualquer tela pode ser compartilhada.

## Pastas
```
src/
  app/          router, providers (QueryClient, Auth, Toaster), RootLayout, RequireRole
  components/   ui/, sections/, pets/, forms/, layout/   (sem acesso à API)
  features/     adocao, ongs, foster, auth, conta, ong-painel, admin, doacao, institucional
  services/     api.ts (fetch) + um arquivo por domínio, com as mesmas funções que as telas já usavam
  lib/          funções puras: vaccineStatus, cnpj, dates, format, seo, filters
  schemas/      zod: fonte única dos tipos (z.infer) e validação dos formulários
  styles/       tokens.css (@theme) e base.css
server/
  app.ts        Hono: CSRF, erros, rotas
  auth.ts       senha, sessão, requireUser / requireOng
  db.ts         conexão (pg), transação, insert/patch genéricos
  domain.ts     histórico e notificações
  routes/       auth, me, pets, ongs, solicitations, foster, content, admin, files
db/schema.sql   tabelas (idempotente)
```
Regras:
1. Um componente nunca importa de `services/`; ele usa os hooks de `features/*/hooks`. O `server/` reaproveita os schemas zod de `src/schemas` para validar tudo que chega.
2. Nenhum arquivo `.tsx` passa de cerca de 300 linhas, o que `npm run check:size` verifica.
3. Escritas que tocam mais de uma tabela rodam numa transação (`tx()` em `server/db.ts`): tudo acontece junto ou nada acontece.

## Modelo de dados (Postgres)
Cada tabela tem as colunas usadas em filtros e permissões (`status`, `ong_id`, `adopter_uid`…) e o resto do objeto em `data` (jsonb). As colunas são mantidas em sincronia pelo `insert`/`patch` de `server/db.ts`.

| Tabela | Quem lê | Quem escreve |
|---|---|---|
| `users` | o próprio usuário e o admin | o próprio usuário (só nome, telefone, e-mail e senha) e o admin (`active`) |
| `sessions` | só a API | login, logout, troca de senha |
| `favorites` | o próprio usuário | o próprio usuário |
| `ongs` | todos, se `aprovada`; o dono e o admin, sempre | o dono (sem mudar `status` nem CNPJ) e o admin |
| `pets` | todos, se `publicado`; a ONG dona e o admin, sempre | só a ONG dona cria e edita (publica direto se a ONG estiver aprovada); o admin só oculta, republica ou exclui |
| `pet_history` | quem pode ler o pet | só a API, como efeito das ações |
| `solicitations` | o adotante dono, a ONG do pet e o admin | o adotante cria e cancela; a ONG analisa, aprova, recusa e conclui |
| `foster_requests` | quem relatou, as ONGs aprovadas (pendentes ou aceitos por ela) e o admin | o usuário cria; a ONG aceita, recusa ou promove |
| `notifications` | o destinatário | só a API; o destinatário marca como lida |
| `content` (`partners`, `news`, `stories`) | todos | o admin |
| `inbox` (`donations`, `sponsorLeads`, `contactMessages`) | o admin | qualquer pessoa cria |
| `files` | público (pets e logos); só logados (fotos de resgate) | ONG (pets, logos) e qualquer conta (resgate); só imagens até 5 MB, conferidas pela assinatura do arquivo |

Com o binding `PHOTOS` (R2) configurado, as fotos vão para o R2 em vez da tabela `files`.

**Mudanças de status de um pet** (`status`): `Disponível → Em Processo` (pedido aprovado) `→ Adotado` (adoção concluída). Se o pedido for cancelado ou recusado depois da aprovação, o pet volta a `Disponível`.

**Publicação** (`statusPublicacao`): pet de ONG aprovada nasce `publicado`; de ONG pendente, nasce `em_analise` e vira `publicado` quando o admin aprova a ONG. O admin pode ocultar (`recusado`, rótulo "Oculto", com motivo) e publicar de novo. Se a ONG editar uma ficha oculta, ela volta para `em_analise` e o admin decide. O catálogo só mostra `publicado` de ONG `aprovada`. O admin não tem rota para criar ou editar pets.

**Solicitação:** `pending → in_review → approved | rejected → completed | canceled`.

## Fluxo de dados
- **TanStack Query** guarda o cache das leituras, com chaves por domínio (`['pets', 'publicados']`, `['pet', id]`, `['ong', ongId, 'solicitations']`). As mutations invalidam as chaves afetadas.
- **Catálogo:** uma requisição busca os pets `publicado`, e os filtros, a ordenação e a busca rodam no cliente (`lib/filters.ts`), a partir da query string. Isso atende algumas centenas de pets; se crescer, o caminho é filtrar no SQL com paginação.
- **Favoritos:** quando logado, ficam na tabela `favorites`; sem login, no `localStorage`. No login, os favoritos locais são copiados para a conta.
- **Status de vacina:** `lib/vaccineStatus.ts` calcula, a partir de `proximoReforco` e da data de hoje, se está em dia, vence em até 30 dias ou está atrasada. A função tem testes unitários.
- **Recuperação de senha:** ainda não há serviço de e-mail; a rota responde com orientação para falar com a equipe. A troca de e-mail é feita na hora, confirmando a senha atual.

## Ambiente
- `DATABASE_URL`: no `.env` local e como **Secret** no Cloudflare (Secret do Worker).
- `wrangler.toml`: Worker + `[assets]` em modo SPA, `nodejs_compat` (o driver `pg` usa sockets TCP do Workers) e o bloco opcional do R2.
- Local: `npm run api` (Node + Hono em `:8787`) e `npm run dev` (Vite, com proxy de `/api`). `npm run preview:cf` roda o build no runtime da Cloudflare.
- `scripts/migrate.ts` aplica `db/schema.sql`; `scripts/seed.ts` recria os dados de demonstração.
