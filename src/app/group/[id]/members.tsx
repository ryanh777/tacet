import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Share, StyleSheet } from 'react-native';

import { Button, ErrorText, Screen } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useOnFocus } from '@/hooks/use-on-focus';
import { errorMessage } from '@/lib/errors';
import { inviteLink } from '@/lib/invite-code';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Group = { name: string; ownerId: string | null; members: { id: string; name: string }[] };
type Invite = { code: string; expires_at: string };

export default function Members() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId } = useSession();
  const [group, setGroup] = useState<Group | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [groupResult, memberResult, inviteResult] = await Promise.all([
      supabase.from('groups').select('name, owner_id').eq('id', id).maybeSingle(),
      supabase
        .from('memberships')
        .select('user_id, profiles(name)')
        .eq('group_id', id)
        .order('joined_at')
        .overrideTypes<{ user_id: string; profiles: { name: string } }[], { merge: false }>(),
      supabase.rpc('get_invite', { p_group_id: id }).single<Invite>(),
    ]);
    const failed = groupResult.error ?? memberResult.error ?? inviteResult.error;
    if (failed || !groupResult.data) {
      setError(errorMessage(failed ?? { message: 'not_a_member' }));
      return;
    }
    setError(null);
    setGroup({
      name: groupResult.data.name,
      ownerId: groupResult.data.owner_id,
      members: (memberResult.data ?? []).map((m) => ({ id: m.user_id, name: m.profiles.name })),
    });
    setInvite(inviteResult.data);
  }, [id]);

  useOnFocus(load);

  async function share(code: string, groupName: string) {
    await Share.share({
      message: `Join “${groupName}” on Group plans: ${inviteLink(code)}\n\nOr enter this code in the app: ${code}`,
    });
  }

  async function copy(code: string) {
    await Clipboard.setStringAsync(inviteLink(code));
    setCopied(true);
  }

  async function reset() {
    const { data, error } = await supabase
      .rpc('reset_invite', { p_group_id: id })
      .single<Invite>();
    if (error) setError(errorMessage(error));
    else {
      setError(null);
      setCopied(false);
      setInvite(data);
    }
  }

  async function leave() {
    const { error } = await supabase.rpc('leave_group', { p_group_id: id });
    if (error) setError(errorMessage(error));
    else router.dismissTo('/');
  }

  const confirmReset = () =>
    Alert.alert('Reset the invite?', 'The current link and code will stop working.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: reset },
    ]);

  const confirmLeave = () =>
    Alert.alert(
      'Leave this group?',
      group?.members.length === 1
        ? 'You’re the only member, so the group will be deleted.'
        : 'You’ll need a new invite to come back.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ]
    );

  return (
    <Screen>
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}
      {group && invite && (
        <>
          <ThemedText type="smallBold">Members</ThemedText>
          <ThemedView type="backgroundElement" style={styles.card}>
            {group.members.map((member) => (
              <ThemedText key={member.id}>
                {member.name}
                {member.id === userId ? ' (you)' : ''}
                {member.id === group.ownerId ? ' · owner' : ''}
              </ThemedText>
            ))}
          </ThemedView>

          <ThemedText type="smallBold">Invite friends</ThemedText>
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText selectable style={styles.code}>
              {invite.code}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Works until {new Date(invite.expires_at).toLocaleDateString()}
            </ThemedText>
          </ThemedView>
          <Button title="Share invite" onPress={() => share(invite.code, group.name)} />
          <Button
            title={copied ? 'Link copied' : 'Copy link'}
            kind="secondary"
            onPress={() => copy(invite.code)}
          />
          {group.ownerId === userId && (
            <Button title="Reset invite" kind="secondary" onPress={confirmReset} />
          )}
          <Button title="Leave group" kind="danger" onPress={confirmLeave} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  code: { fontSize: 20, letterSpacing: 2 },
});
