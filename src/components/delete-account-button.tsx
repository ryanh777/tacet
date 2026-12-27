import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, ErrorText } from '@/components/form';
import { errorMessage } from '@/lib/errors';
import { unregisterPhone } from '@/lib/push';
import { supabase } from '@/lib/supabase';

export function DeleteAccountButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('delete_account');
    if (error) {
      setBusy(false);
      setError(errorMessage(error));
      return;
    }
    await unregisterPhone();
    await supabase.auth.signOut({ scope: 'local' });
  }

  const confirm = () =>
    Alert.alert(
      'Delete your account?',
      'You’ll leave all your groups and plans, and your details will be deleted. Ideas you posted stay, without any link to you. This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: deleteAccount },
      ]
    );

  return (
    <>
      <Button title="Delete my account" kind="danger" busy={busy} onPress={confirm} />
      <ErrorText>{error}</ErrorText>
    </>
  );
}
