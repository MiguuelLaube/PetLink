import { api } from './api';
import type { UserProfile } from '@/schemas';

export async function updateOwnProfile(_uid: string, data: Partial<Pick<UserProfile, 'name' | 'phone'>>) {
  await api('/me', { method: 'PATCH', json: data });
}

export const listUsers = () => api<UserProfile[]>('/admin/users');

export async function setUserActive(uid: string, active: boolean) {
  await api(`/admin/users/${encodeURIComponent(uid)}`, { method: 'PATCH', json: { active } });
}
