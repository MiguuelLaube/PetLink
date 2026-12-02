import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getSession, onAuthChange } from '@/services/auth';
import { mergeLocalFavorites } from '@/services/favorites';
import type { Ong, UserProfile } from '@/schemas';
import { AuthContext, type SessionUser } from './AuthContext';

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [ong, setOng] = useState<Ong | null>(null);
  const [loading, setLoading] = useState(true);
  const lastUid = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await getSession();
      setProfile(s.profile);
      setOng(s.ong);
      const uid = s.profile?.uid ?? null;
      if (uid && uid !== lastUid.current && s.profile?.role === 'user') {
        await mergeLocalFavorites(uid).catch(() => undefined);
        qc.invalidateQueries({ queryKey: ['favorites'] });
      }
      if (!uid && lastUid.current) qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'public' });
      lastUid.current = uid;
    } catch {
      setProfile(null);
      setOng(null);
    } finally {
      setLoading(false);
    }
  }, [qc]);

  useEffect(() => {
    void load();
    return onAuthChange(() => {
      setLoading(true);
      void load();
    });
  }, [load]);

  const user = useMemo<SessionUser | null>(
    () => (profile ? { uid: profile.uid, email: profile.email, name: profile.name } : null),
    [profile],
  );
  const value = useMemo(() => ({ user, profile, ong, loading, refresh: load }), [user, profile, ong, loading, load]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
