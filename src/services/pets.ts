import { api, apiOrNull } from './api';
import type { HistoryEntry, Pet, PetInput, PetStatus } from '@/schemas';

const enc = encodeURIComponent;

export const listPublishedPets = () => api<Pet[]>('/pets');

export const listPetsByOng = (ongId: string, onlyPublished: boolean) =>
  api<Pet[]>(`/ongs/${enc(ongId)}/pets${onlyPublished ? '' : '?all=1'}`);

export const listAllPets = () => api<Pet[]>('/admin/pets');

/** Pet em análise/recusado é invisível para quem não é dono: vem como null. */
export const getPet = (id: string) => apiOrNull<Pet>(`/pets/${enc(id)}`);

export const listHistory = (petId: string) => api<HistoryEntry[]>(`/pets/${enc(petId)}/history`);

interface Actor {
  name: string;
  uid: string;
}

/** Cadastra um pet da ONG. Com a ONG aprovada, já entra publicado. */
export async function createPet(
  input: PetInput,
  _ong: { id: string; name: string },
  _actor: Actor,
  extra?: { originFosterId?: string },
): Promise<string> {
  const { id } = await api<{ id: string }>('/ong/pets', { json: { input, originFosterId: extra?.originFosterId } });
  return id;
}

/** Edição pela ONG (continua publicada; se o admin tinha ocultado, volta para revisão). */
export async function updatePet(id: string, input: PetInput, _ongName: string, _actor: Actor) {
  await api(`/ong/pets/${enc(id)}`, { method: 'PUT', json: { input } });
}

export async function setPetStatus(id: string, status: PetStatus) {
  await api(`/ong/pets/${enc(id)}/status`, { method: 'PATCH', json: { status } });
}

export async function deletePet(id: string) {
  await api(`/pets/${enc(id)}`, { method: 'DELETE' });
}

/** Admin (moderação) publica ou oculta um pet. */
export async function reviewPet(id: string, decision: 'publicado' | 'recusado', _actor: Actor, reason?: string) {
  await api(`/admin/pets/${enc(id)}/review`, { json: { decision, reason } });
}
