-- PetLink: esquema do Postgres (Neon).
-- Cada tabela guarda as colunas usadas em filtros/permissões e o resto do objeto em `data` (jsonb).
-- Idempotente: pode rodar de novo sem apagar nada.

CREATE TABLE IF NOT EXISTS users (
  id            text PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('user', 'ong', 'admin')),
  ong_id        text,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  data          jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS ongs (
  id         text PRIMARY KEY,
  owner_uid  text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     text NOT NULL CHECK (status IN ('pendente', 'aprovada', 'recusada')),
  featured   boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  data       jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS pets (
  id                text PRIMARY KEY,
  ong_id            text NOT NULL REFERENCES ongs(id) ON DELETE CASCADE,
  status            text NOT NULL CHECK (status IN ('Disponível', 'Em Processo', 'Adotado')),
  status_publicacao text NOT NULL CHECK (status_publicacao IN ('em_analise', 'publicado', 'recusado')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  data              jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS pets_pub ON pets(status_publicacao);
CREATE INDEX IF NOT EXISTS pets_ong ON pets(ong_id);

CREATE TABLE IF NOT EXISTS pet_history (
  id     text PRIMARY KEY,
  pet_id text NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  date   timestamptz NOT NULL DEFAULT now(),
  data   jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS history_pet ON pet_history(pet_id, date DESC);

CREATE TABLE IF NOT EXISTS solicitations (
  id          text PRIMARY KEY,
  pet_id      text NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  ong_id      text NOT NULL,
  adopter_uid text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  data        jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS sol_ong ON solicitations(ong_id);
CREATE INDEX IF NOT EXISTS sol_adopter ON solicitations(adopter_uid);

CREATE TABLE IF NOT EXISTS foster_requests (
  id                text PRIMARY KEY,
  requester_uid     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status            text NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
  handled_by_ong_id text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  data              jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS notifications (
  id            text PRIMARY KEY,
  recipient_uid text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read          boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  data          jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS notif_user ON notifications(recipient_uid);

CREATE TABLE IF NOT EXISTS favorites (
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pet_id     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, pet_id)
);

-- partners, news, stories
CREATE TABLE IF NOT EXISTS content (
  kind text NOT NULL CHECK (kind IN ('partners', 'news', 'stories')),
  id   text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (kind, id)
);

-- donations, sponsorLeads, contactMessages (só o admin lê)
CREATE TABLE IF NOT EXISTS inbox (
  id         text PRIMARY KEY,
  kind       text NOT NULL CHECK (kind IN ('donations', 'sponsorLeads', 'contactMessages')),
  created_at timestamptz NOT NULL DEFAULT now(),
  data       jsonb NOT NULL DEFAULT '{}'
);

-- Fotos enviadas (usado quando o bucket R2 não está configurado).
CREATE TABLE IF NOT EXISTS files (
  key          text PRIMARY KEY,
  owner_uid    text NOT NULL,
  content_type text NOT NULL,
  bytes        bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
