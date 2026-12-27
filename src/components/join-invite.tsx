import { router } from 'expo-router';
import { useCallback, useState } from 'react';

import { Button, ErrorText, Screen } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { useOnFocus } from '@/hooks/use-on-focus';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

type Preview = { group_id: string; group_name: string; already_member: boolean };

/** Shows which group an invite is for. onClose runs once it has been used or declined. */
export function JoinInvite({ code, onClose }: { code: string; onClose?: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .rpc('preview_invite', { p_code: code })
      .single<Preview>();
    setError(error ? errorMessage(error) : null);
    setPreview(data);
  }, [code]);

  useOnFocus(load);

  function openGroup(id: string) {
    onClose?.();
    // Back from the group should lead to the Groups list, not to this invite.
    router.dismissTo('/');
    router.push({ pathname: '/group/[id]', params: { id } });
  }

  function decline() {
    onClose?.();
    router.dismissTo('/');
  }

  async function join() {
    setBusy(true);
    const { data, error } = await supabase.rpc('join_group', { p_code: code });
    setBusy(false);
    if (error) setError(errorMessage(error));
    else openGroup(data);
  }

  return (
    <Screen>
      {preview && (
        <>
          <ThemedText type="subtitle">{preview.group_name}</ThemedText>
          {preview.already_member ? (
            <>
              <ThemedText>You’re already in this group.</ThemedText>
              <Button title="Open group" onPress={() => openGroup(preview.group_id)} />
            </>
          ) : (
            <>
              <ThemedText>You’ve been invited. Members will see your name.</ThemedText>
              <Button title="Join group" onPress={join} busy={busy} />
            </>
          )}
        </>
      )}
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}
      <Button title="Not now" kind="secondary" onPress={decline} />
    </Screen>
  );
}
