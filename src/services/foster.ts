import { api } from './api';
import { uploadImage } from './storage';
import type { FosterInput, FosterRequest, Ong } from '@/schemas';

export async function createFosterRequest(
  input: FosterInput,
  photos: File[],
  _requester: { uid: string; name: string; email: string },
): Promise<string> {
  const photoUrls = await Promise.all(photos.slice(0, 4).map((f) => uploadImage('foster', f)));
  const { id } = await api<{ id: string }>('/foster', { json: { input, photoUrls } });
  return id;
}

export const listMyFosterRequests = (_uid: string) => api<FosterRequest[]>('/me/foster');

/** Para a ONG: pedidos pendentes (de todos) + os que ela já tratou. */
export const listFosterForOng = (_ongId: string) => api<FosterRequest[]>('/ong/foster');

export async function acceptFoster(req: FosterRequest, _ong: Ong) {
  await api(`/foster/${encodeURIComponent(req.id)}/accept`, { method: 'POST' });
}

export async function declineFoster(req: FosterRequest, _ong: Ong, reason: string) {
  await api(`/foster/${encodeURIComponent(req.id)}/decline`, { json: { reason } });
}
