import { useState } from 'react';

import { Button, ErrorText } from '@/components/form';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export function SignOutButton() {
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    // "local" signs out this phone only and works offline.
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) setError(errorMessage(error));
  }

  return (
    <>
      <Button title="Sign out" kind="danger" onPress={signOut} />
      <ErrorText>{error}</ErrorText>
    </>
  );
}
