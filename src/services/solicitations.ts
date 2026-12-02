import { api } from './api';
import type { AdoptionQuestionnaire, Ong, Pet, Solicitation, SolicitationStatus } from '@/schemas';

export const OPEN_STATUSES: SolicitationStatus[] = ['pending', 'in_review', 'approved'];

const act = (id: string, action: string, json?: unknown) =>
  api(`/solicitations/${encodeURIComponent(id)}/${action}`, { method: 'POST', json });

/** Adotante envia o questionário. */
export async function createSolicitation(pet: Pet, form: AdoptionQuestionnaire, _adopterUid: string) {
  const { id } = await api<{ id: string }>('/solicitations', { json: { petId: pet.id, form } });
  return id;
}

export const listMySolicitations = (_uid: string) => api<Solicitation[]>('/me/solicitations');
export const listOngSolicitations = (_ongId: string) => api<Solicitation[]>('/ong/solicitations');
export const listAllSolicitations = () => api<Solicitation[]>('/admin/solicitations');

interface OngActor {
  ong: Ong;
  uid: string;
}

export const markInReview = (sol: Solicitation) => act(sol.id, 'review');

/** ONG aprova: libera o contato para o adotante e o pet fica "Em Processo". */
export const approveSolicitation = (sol: Solicitation, _a: OngActor) => act(sol.id, 'approve');

/** ONG recusa (motivo obrigatório). */
export const rejectSolicitation = (sol: Solicitation, reason: string, _a: OngActor) => act(sol.id, 'reject', { reason });

/** ONG conclui: o pet vira "Adotado" e os outros pedidos abertos são encerrados (no servidor). */
export const completeAdoption = (sol: Solicitation, _others: Solicitation[], _a: OngActor) => act(sol.id, 'complete');

/** Adotante desiste do pedido. */
export const cancelSolicitation = (sol: Solicitation) => act(sol.id, 'cancel');
