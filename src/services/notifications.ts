import { api } from './api';
import type { AppNotification } from '@/schemas';

export const listNotifications = (_uid: string) => api<AppNotification[]>('/me/notifications');

export async function markNotificationRead(id: string) {
  await api(`/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
}
