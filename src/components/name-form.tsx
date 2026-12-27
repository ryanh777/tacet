import { useState } from 'react';

import { Button, ErrorText, Field } from '@/components/form';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export function NameForm({ onSaved }: { onSaved?: () => void }) {
  const session = useSession();
  const [name, setName] = useState(session.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('set_name', { p_name: name.trim() });
    if (!error) await session.reload();
    setBusy(false);
    if (error) setError(errorMessage(error));
    else onSaved?.();
  }

  return (
    <>
      <Field
        label="Name"
        value={name}
        onChangeText={setName}
        textContentType="name"
        autoCorrect={false}
        maxLength={50}
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Save" onPress={save} busy={busy} disabled={!name.trim()} />
    </>
  );
}
