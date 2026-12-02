import { api, apiOrNull } from './api';
import type { DonationInput, NewsItem, Partner, Story } from '@/schemas';

type ContentKind = 'partners' | 'news' | 'stories';
type ContentMap = { partners: Partner; news: NewsItem; stories: Story };

export const listContent = <K extends ContentKind>(kind: K) => api<ContentMap[K][]>(`/content/${kind}`);

export const getNews = (id: string) => apiOrNull<NewsItem>(`/content/news/${encodeURIComponent(id)}`);

export async function saveContent<K extends ContentKind>(kind: K, data: Omit<ContentMap[K], 'id'>, id?: string) {
  const out = await api<{ id: string }>(`/admin/content/${kind}${id ? `/${encodeURIComponent(id)}` : ''}`, {
    method: 'PUT',
    json: data,
  });
  return out.id;
}

export async function deleteContent(kind: ContentKind, id: string) {
  await api(`/admin/content/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// A doação é simulada; o ponto de integração do pagamento está em server/routes/content.ts (TODO PAGAMENTO).
export async function registerDonation(input: DonationInput) {
  await api('/donations', { json: input });
}

export async function sendSponsorLead(data: { name: string; email: string; message: string }) {
  await api('/sponsor-leads', { json: data });
}

export async function sendContactMessage(data: { name: string; email: string; message: string }) {
  await api('/contact', { json: data });
}

export interface InboxItem {
  id: string;
  name?: string;
  email?: string;
  message?: string;
  amount?: number;
  frequency?: 'unica' | 'mensal';
  createdAt: string;
}

/** Caixa de entrada do admin: doações simuladas, patrocinadores e mensagens de contato. */
export const listInbox = (kind: 'donations' | 'sponsorLeads' | 'contactMessages') => api<InboxItem[]>(`/admin/inbox/${kind}`);
