# PetLink · Conexão e amor animal

Plataforma pt-BR que conecta **ONGs**, **adotantes** e **administradores** para adoção responsável, lar temporário e doações.

- **Front:** React 19, TypeScript, Vite 6, Tailwind CSS 4, React Router 7, TanStack Query, react-hook-form, zod, motion, lucide-react.
- **Back:** API em [Hono](https://hono.dev) rodando no **Cloudflare Workers** (`server/`, com os arquivos estáticos do site no mesmo Worker), banco **Postgres no Neon**. Login com sessão em cookie `httpOnly`, senhas com PBKDF2. Fotos no Postgres ou, se configurado, no **Cloudflare R2**.
- **Documentação:** [`DESIGN.md`](DESIGN.md) (tokens e componentes) e [`ARCHITECTURE.md`](ARCHITECTURE.md) (rotas, dados, perfis e permissões).

---

## Rodar localmente

Pré-requisitos: Node 20+ e um Postgres. Pode ser o da sua máquina ou um banco de teste no Neon (crie um *branch* `dev` no painel do Neon e use a connection string dele).

```bash
npm install
cp .env.example .env          # no Windows: Copy-Item .env.example .env
```

Ajuste `DATABASE_URL` no `.env`, crie as tabelas e coloque os dados de demonstração:

```bash
npm run db:migrate
npm run seed
```

Em um terminal, suba a API; em outro, o site:

```bash
npm run api
npm run dev
```

O site abre em http://localhost:5173 e o Vite encaminha `/api` para a API em `:8787`.

> O `npm run seed` **apaga e recria** todos os dados. Em banco que não seja local, ele só roda com `SEED_FORCE=1`.

### Usuários de teste (somente local)

No banco local, todos usam a senha `PetLink@2026`. Num banco remoto (Neon), o seed gera outra senha e mostra no terminal.

| Perfil | E-mail | O que dá para testar |
|---|---|---|
| Adotante | `adotante@petlink.local` | favoritos, questionário, "Minhas adoções" (já tem um pedido aprovado do Thor) |
| Adotante 2 | `carla@petlink.local` | pedido pendente do Tomás e um relato de resgate |
| ONG | `ong@petlink.local` | painel da **Amigos de Patas**: pets, candidatos, lar temporário e perfil |
| ONGs 2–4 | `ong2@…`, `ong3@…`, `ong4@petlink.local` | a `ong4` é a **Lar das Patinhas**, ainda pendente de aprovação |
| Admin | `admin@petlink.local` | cria e aprova ONGs, oculta pets, métricas, usuários, conteúdo e mensagens (não cadastra pets) |

O seed cria 16 animais (2 da ONG pendente, que só entram no catálogo quando ela for aprovada, 1 adotado, 1 em processo; alguns com vacina atrasada ou vencendo e com necessidades especiais), 4 ONGs, 4 parceiros, 3 notícias e 3 histórias. As datas de vacina são calculadas a partir do dia em que o seed roda.

> As histórias, notícias e parceiros do seed são **dados de demonstração**. Troque-os por conteúdo real (com autorização das famílias) pelo painel do admin antes de publicar.

## Quem publica os animais

- **A ONG cadastra os pets.** No painel da ONG (`/ong/painel` › Pets › Cadastrar pet) ela preenche a ficha, as vacinas e as fotos. Com a ONG aprovada, o pet entra **direto no catálogo**, sem esperar revisão.
- **O admin cria as contas das ONGs.** Em `/admin` › ONGs › **Nova ONG**, o admin preenche os dados da ONG, o e-mail e uma senha inicial. A ONG já nasce aprovada; é só passar o e-mail e a senha para ela entrar. A ONG também pode se cadastrar sozinha em `/cadastro-ong` e esperar a aprovação.
- **O admin não cadastra pets.** Ele modera: pode **ocultar** uma ficha do catálogo (com motivo, que a ONG vê no painel) e publicar de novo depois que a ONG corrigir.
- Pets de ONG **pendente** ou **suspensa** não aparecem no catálogo. Quando o admin aprova a ONG, os pets que ela já tinha cadastrado são publicados.

---

## Testes e verificações

| Comando | O que faz |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | testes unitários (status de vacina, CNPJ, filtros do catálogo) |
| `npm run test:api` | testa as permissões e todas as funções da API, rota por rota (precisa do Postgres local) |
| `npm run e2e` | Playwright: fluxo completo de adoção, ONG publicando direto, admin criando ONG e ocultando pet, lar temporário → pet, filtros na URL (sobe a API e o Vite sozinho; rode `npm run seed` antes) |
| `npm run check:size` | falha se algum `.tsx` passar de 300 linhas |
| `npm run check:graph` | `madge` (dependência circular) e `knip` (código morto) |
| `npm run build` | typecheck e build de produção em `dist/` |

---

## Publicar (Neon + Cloudflare Pages)

### 1. Banco no Neon

1. Crie uma conta e um projeto em https://neon.tech (região mais próxima: *São Paulo* ou *US East*).
2. Em **Connect**, copie a connection string **pooled** (`postgres://…-pooler…/neondb?sslmode=require`).
3. No seu PC, crie as tabelas apontando para o Neon (PowerShell):

```powershell
$env:DATABASE_URL="COLE_AQUI_A_CONNECTION_STRING"
```

```powershell
npm run db:migrate
```

4. Opcional: para começar com os dados de demonstração, rode `$env:SEED_FORCE="1"` (no cmd: `set SEED_FORCE=1`) e depois `npm run seed`. Fora do banco local, o seed **gera uma senha forte** para as contas de demonstração e mostra no terminal junto com os logins (`admin@petlink.local` é o admin).

### 2. Site e API no Cloudflare (Workers)

1. No painel do Cloudflare: **Workers & Pages › Create › Import a repository** e escolha `PetLink`.
2. Build command `npm run build`; deploy command `npx wrangler deploy` (o padrão).
3. Faça o primeiro deploy. Depois, em *Settings › Variables and Secrets*, adicione `DATABASE_URL` (tipo **Secret**) com a connection string do Neon e rode o deploy de novo.
4. O `wrangler.toml` já define tudo: o site (`dist/`) é servido como arquivos estáticos em modo SPA, e só `/api/*` passa pelo Worker (`server/worker.ts`), com `nodejs_compat` para o driver `pg`.
5. Crie o primeiro admin: cadastre-se pelo site e rode no **SQL Editor** do Neon:

```sql
UPDATE users SET role = 'admin', data = data || '{"role":"admin"}' WHERE email = 'seu@email.com';
```

**Fotos no R2 (opcional, recomendado se houver muitas fotos):** crie um bucket R2 chamado `petlink-fotos`, descomente o bloco `[[r2_buckets]]` do `wrangler.toml` (binding `PHOTOS`) e faça push. Sem isso, as fotos ficam numa tabela do Postgres.

O arquivo `public/_headers` (segurança e cache) já vai no build. Cada push em `main` publica de novo.

Para testar o build com o runtime da Cloudflare na sua máquina: `npm run preview:cf`.

### Pagamentos

A doação é **simulada**: ela só grava um registro em `donations` com `status: "simulado"`. O ponto de integração com Pix, Mercado Pago ou Stripe está marcado com `// TODO PAGAMENTO:` em `server/routes/content.ts`.

---

## Estrutura

```
src/
  app/         router e providers
  components/  ui/, sections/, pets/, forms/, layout/  (só UI)
  features/    páginas e hooks por domínio (adocao, ongs, foster, auth, conta, ong-painel, admin, doacao, institucional)
  services/    único ponto de acesso à API (fetch em /api)
  lib/         funções puras (vacinas, CNPJ, filtros, datas, SEO)
  schemas/     zod: tipos e validação
  styles/      tokens.css (@theme) e base.css
server/        API (Hono): rotas, sessão, acesso ao Postgres
db/            schema.sql
scripts/       migrate, seed e verificações
tests/         unitários e regras
e2e/           Playwright
```
