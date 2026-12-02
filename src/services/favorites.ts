import { api } from './api';
import { readLocal, writeLocal } from '@/lib/storage';

const LOCAL_KEY = 'petlink:favoritos';

export function readLocalFavorites(): string[] {
  return readLocal<string[]>(LOCAL_KEY, []);
}

export function writeLocalFavorites(ids: string[]) {
  writeLocal(LOCAL_KEY, ids);
}

export const listFavorites = (_uid: string) => api<string[]>('/me/favorites');

export async function setFavorite(_uid: string, petId: string, on: boolean) {
  await api(`/me/favorites/${encodeURIComponent(petId)}`, { method: on ? 'PUT' : 'DELETE' });
}

/** Ao entrar, copia os favoritos feitos sem login para a conta. */
export async function mergeLocalFavorites(_uid: string) {
  const local = readLocalFavorites();
  if (!local.length) return;
  await api('/me/favorites/merge', { json: { ids: local } });
  writeLocalFavorites([]);
}
