import { createContext, useContext } from 'react';
import type { Ong, UserProfile } from '@/schemas';

/** Usuário logado (dados mínimos da sessão). */
export interface SessionUser {
  uid: string;
  email: string;
  name: string;
}

export interface AuthState {
  user: SessionUser | null;
  profile: UserProfile | null;
  ong: Ong | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

export const AuthContext = createContext<AuthState>({
  user: null,
  profile: null,
  ong: null,
  loading: true,
  refresh: async () => {},
});

export const useAuth = () => useContext(AuthContext);
