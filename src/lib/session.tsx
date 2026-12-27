import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

type Status = 'loading' | 'error' | 'signedOut' | 'banned' | 'needsName' | 'ready';

type Session = {
  status: Status;
  error: string | null;
  userId: string | null;
  name: string | null;
  /** Loads the profile again, after saving a name or a failed load. */
  reload: () => Promise<void>;
};

type Profile = { userId: string; name: string | null; banned: boolean; error: string | null };

const SessionContext = createContext<Session | null>(null);

export function useSession() {
  const value = use(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}

async function fetchProfile(userId: string): Promise<Profile> {
  const [{ data, error }, banned] = await Promise.all([
    supabase.from('profiles').select('name').eq('id', userId).maybeSingle(),
    // If this fails, carry on: the server refuses a banned person anyway.
    supabase.rpc('am_i_banned'),
  ]);
  return {
    userId,
    name: data?.name ?? null,
    banned: banned.data === true,
    error: error ? errorMessage(error) : null,
  };
}

export function SessionProvider({ children }: PropsWithChildren) {
  // undefined: still reading the saved session. null: signed out.
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    // Don't call Supabase inside this callback: it can deadlock the client.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      if (!session) setProfile(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    fetchProfile(userId).then((result) => {
      if (current) setProfile(result);
    });
    return () => {
      current = false;
    };
  }, [userId]);

  const reload = useCallback(async () => {
    if (userId) setProfile(await fetchProfile(userId));
  }, [userId]);

  const value = useMemo<Session>(() => {
    // Ignore a profile left over from a previous account.
    const own = profile && profile.userId === userId ? profile : null;
    let status: Status = 'ready';
    if (userId === undefined) status = 'loading';
    else if (userId === null) status = 'signedOut';
    else if (!own) status = 'loading';
    else if (own.error) status = 'error';
    else if (own.banned) status = 'banned';
    else if (!own.name) status = 'needsName';
    return {
      status,
      error: own?.error ?? null,
      userId: userId ?? null,
      name: own?.name ?? null,
      reload,
    };
  }, [userId, profile, reload]);

  return <SessionContext value={value}>{children}</SessionContext>;
}
