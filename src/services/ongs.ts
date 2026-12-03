import { api, apiOrNull } from './api';
import type { Ong, OngProfileInput, OngStatus } from '@/schemas';

export const listApprovedOngs = () => api<Ong[]>('/ongs');
export const listAllOngs = () => api<Ong[]>('/admin/ongs');
export const getOng = (id: string) => apiOrNull<Ong>(`/ongs/${encodeURIComponent(id)}`);

/** A ONG edita o próprio perfil (CNPJ e status não mudam por aqui). */
export async function updateOngProfile(_id: string, data: Omit<OngProfileInput, 'cnpj'>) {
  await api('/ong/profile', { method: 'PUT', json: data });
}

export async function setOngStatus(id: string, status: OngStatus, motivoRecusa?: string) {
  await api(`/admin/ongs/${encodeURIComponent(id)}`, { method: 'PATCH', json: { status, motivoRecusa } });
}

export async function setOngFeatured(id: string, featured: boolean) {
  await api(`/admin/ongs/${encodeURIComponent(id)}`, { method: 'PATCH', json: { featured } });
}

/** Admin cria a conta da ONG (login + perfil), já aprovada. */
export const createOngByAdmin = (input: OngProfileInput & { responsible: string; password: string }) =>
  api<{ uid: string; ongId: string }>('/admin/ongs', { json: input });
