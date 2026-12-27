import { router } from 'expo-router';
import { useState } from 'react';

import { Button, ErrorText, Field, Screen } from '@/components/form';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export default function NewGroup() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc('create_group', { p_name: name.trim() });
    setBusy(false);
    if (error) setError(errorMessage(error));
    else router.replace({ pathname: '/group/[id]', params: { id: data } });
  }

  return (
    <Screen>
      <Field
        label="Group name"
        value={name}
        onChangeText={setName}
        placeholder="Climbing crew"
        maxLength={60}
        autoFocus
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Create group" onPress={create} busy={busy} disabled={!name.trim()} />
    </Screen>
  );
}
