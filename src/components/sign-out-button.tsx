import { useState } from 'react';

import { Button, ErrorText } from '@/components/form';
import { errorMessage } from '@/lib/errors';
import { unregisterPhone } from '@/lib/push';
import { supabase } from '@/lib/supabase';

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setBusy(true);
    await unregisterPhone();
    // "local" signs out this phone only and works offline.
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    setBusy(false);
    if (error) setError(errorMessage(error));
  }

  return (
    <>
      <Button title="Sign out" kind="danger" busy={busy} onPress={signOut} />
      <ErrorText>{error}</ErrorText>
    </>
  );
}
