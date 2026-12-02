import { db, type App } from '../app';
import { currentUser, requireUser } from '../auth';
import { HttpError } from '../db';

const MAX = 5 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

/** Confere a assinatura do arquivo, não só o tipo que o navegador informou. */
function looksLikeImage(b: Uint8Array) {
  const hex = [...b.slice(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('');
  return (
    hex.startsWith('ffd8ff') || // jpeg
    hex.startsWith('89504e47') || // png
    hex.startsWith('47494638') || // gif
    (hex.startsWith('52494646') && hex.slice(16, 24) === '57454250') // webp
  );
}

export function fileRoutes(app: App) {
  /** Upload de uma foto. Pastas: pets e ongs (só ONG), foster (qualquer conta). */
  app.post('/files', (c) =>
    db(c, async (sql) => {
      const folder = c.req.query('folder') ?? '';
      if (!['pets', 'ongs', 'foster'].includes(folder)) throw new HttpError(400, 'Pasta inválida.');
      const u = await requireUser(c, sql, ...(folder === 'foster' ? [] : (['ong'] as const)));
      const form = await c.req.formData().catch(() => null);
      const file = form?.get('file');
      if (!file || typeof file === 'string') throw new HttpError(400, 'Envie um arquivo.');
      if (file.size > MAX) throw new HttpError(413, 'Cada foto pode ter no máximo 5 MB.');
      const ext = TYPES[file.type];
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!ext || !looksLikeImage(bytes)) throw new HttpError(400, 'Envie apenas imagens (JPG, PNG ou WebP).');

      const key = `${folder}/${u.uid}/${crypto.randomUUID()}.${ext}`;
      if (c.env.PHOTOS) {
        await c.env.PHOTOS.put(key, bytes.buffer as ArrayBuffer, { httpMetadata: { contentType: file.type } });
      } else {
        await sql.query('INSERT INTO files (key, owner_uid, content_type, bytes) VALUES ($1, $2, $3, $4)', [
          key,
          u.uid,
          file.type,
          Buffer.from(bytes),
        ]);
      }
      return c.json({ url: `${new URL(c.req.url).origin}/api/files/${key}` });
    }),
  );

  app.get('/files/*', async (c) => {
    const key = c.req.path.replace(/^\/api\/files\//, '');
    // Fotos de resgate só para quem está logado.
    const isPrivate = key.startsWith('foster/');
    if (isPrivate) {
      const ok = await db(c, async (sql) => !!(await currentUser(c, sql)));
      if (!ok) throw new HttpError(401, 'Entre na sua conta para ver esta foto.');
    }
    const cache = isPrivate ? 'private, max-age=3600' : 'public, max-age=31536000, immutable';
    if (c.env.PHOTOS) {
      const obj = await c.env.PHOTOS.get(key);
      if (!obj) throw new HttpError(404, 'Foto não encontrada.');
      return new Response(obj.body, {
        headers: { 'content-type': obj.httpMetadata?.contentType ?? 'image/jpeg', 'cache-control': cache },
      });
    }
    const row = await db(c, async (sql) => (await sql.query('SELECT content_type, bytes FROM files WHERE key = $1', [key])).rows[0]);
    if (!row) throw new HttpError(404, 'Foto não encontrada.');
    return new Response(new Uint8Array(row.bytes), {
      headers: { 'content-type': row.content_type, 'cache-control': cache, 'x-content-type-options': 'nosniff' },
    });
  });
}
