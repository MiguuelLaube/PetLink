import { api } from './api';

const MAX = 5 * 1024 * 1024;

/** Envia uma imagem e devolve a URL pública. `folder`: pets, ongs ou foster. */
export async function uploadImage(folder: string, file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Envie apenas imagens (JPG, PNG ou WebP).');
  if (file.size > MAX) throw new Error('Cada foto pode ter no máximo 5 MB.');
  const form = new FormData();
  form.append('file', file);
  const { url } = await api<{ url: string }>(`/files?folder=${encodeURIComponent(folder.split('/')[0])}`, { form });
  return url;
}
