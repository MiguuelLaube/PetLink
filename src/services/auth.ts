import { api } from './api';
import type { Ong, OngProfileInput, UserProfile } from '@/schemas';

export interface Session {
  profile: UserProfile | null;
  ong: Ong | null;
}

/** Avisa a tela quando alguém entra ou sai (nesta aba). */
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
export function onAuthChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export const getSession = () => api<Session>('/auth/me');

export async function signIn(email: string, password: string): Promise<Session> {
  await api('/auth/login', { json: { email, password } });
  emit();
  return getSession();
}

export async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
  emit();
}

export async function signUpAdopter(input: { name: string; email: string; phone: string; password: string }) {
  const out = await api<{ uid: string }>('/auth/signup', { json: input });
  emit();
  return out;
}

/** Cria a conta da ONG: usuário com role 'ong' + ONG pendente. */
export async function signUpOng(input: OngProfileInput & { responsible: string; password: string }) {
  const out = await api<{ uid: string; ongId: string }>('/auth/signup-ong', { json: input });
  emit();
  return out;
}

export const requestPasswordReset = (email: string) => api('/auth/reset', { json: { email } });

export const changePassword = (current: string, next: string) => api('/auth/password', { json: { current, next } });

export async function changeEmail(current: string, email: string) {
  await api('/auth/email', { json: { current, email } });
  emit();
}
