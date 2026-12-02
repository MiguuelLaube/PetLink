import { insert, newId, nowIso, type Sql } from './db';
import type { AppNotification, HistoryEntry, Ong } from '../src/schemas';

export async function addHistory(sql: Sql, petId: string, entry: Omit<HistoryEntry, 'id' | 'date'>) {
  await insert(sql, 'pet_history', newId(), { ...entry, petId, date: nowIso() });
}

export async function addNotification(sql: Sql, n: Omit<AppNotification, 'id' | 'read' | 'createdAt'>) {
  await insert(sql, 'notifications', newId(), { ...n, read: false, createdAt: nowIso() });
}

export const ongContact = (ong: Ong) => ({
  phone: ong.phone,
  email: ong.email,
  address: `${ong.address}, ${ong.city} - ${ong.state}`,
});

export { firstName } from '../src/lib/format';
