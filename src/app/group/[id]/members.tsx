import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Share, StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Button, ErrorText, Screen } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useOnFocus } from '@/hooks/use-on-focus';
import { errorMessage } from '@/lib/errors';
import { inviteLink } from '@/lib/invite-code';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Member = { id: string; name: string };
type Group = { name: string; ownerId: string | null; members: Member[]; removed: Member[] };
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
    // Only the owner may ask who has been removed.
    const removed =
      groupResult.data.owner_id === userId
        ? await supabase.rpc('removed_members', { p_group_id: id })
        : null;
    if (removed?.error) {
      setError(errorMessage(removed.error));
      return;
    }
    setError(null);
    setGroup({
      name: groupResult.data.name,
      ownerId: groupResult.data.owner_id,
      members: (memberResult.data ?? []).map((m) => ({ id: m.user_id, name: m.profiles.name })),
      removed: (removed?.data ?? []).map((m: { user_id: string; name: string }) => ({
        id: m.user_id,
        name: m.name,
      })),
    });
    setInvite(inviteResult.data);
  }, [id, userId]);

  useOnFocus(load);

  async function share(code: string, groupName: string) {
    await Share.share({
      message: `Join “${groupName}” on Tacet: ${inviteLink(code)}\n\nOr enter this code in the app: ${code}`,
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

  async function change(action: 'remove_member' | 'allow_back', member: Member) {
    const { error } = await supabase.rpc(action, { p_group_id: id, p_user_id: member.id });
    if (error) setError(errorMessage(error));
    else {
      // Removing someone also replaces the invite.
      setCopied(false);
      await load();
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

  const confirmRemove = (member: Member) =>
    Alert.alert(
      `Remove ${member.name}?`,
      'They’ll come off the group’s plans and can’t rejoin unless you allow it. Ideas in the group stay. The invite link will change.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => change('remove_member', member),
        },
      ]
    );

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
          <ThemedText accessibilityRole="header" type="smallBold">
            Members
          </ThemedText>
          <Card>
            {group.members.map((member) => (
              <View key={member.id} style={styles.member}>
                <ThemedText style={styles.name}>
                  {member.name}
                  {member.id === userId ? ' (you)' : ''}
                  {member.id === group.ownerId ? ' · owner' : ''}
                </ThemedText>
                {member.id !== userId && (
                  <View style={styles.actions}>
                    <Button
                      title="Report"
                      kind="secondary"
                      onPress={() =>
                        router.push({
                          pathname: '/report',
                          params: { groupId: id, memberId: member.id, name: member.name },
                        })
                      }
                    />
                    {group.ownerId === userId && (
                      <Button title="Remove" kind="danger" onPress={() => confirmRemove(member)} />
                    )}
                  </View>
                )}
              </View>
            ))}
          </Card>

          {group.removed.length > 0 && (
            <>
              <ThemedText accessibilityRole="header" type="smallBold">
                Removed
              </ThemedText>
              <Card>
                {group.removed.map((member) => (
                  <View key={member.id} style={styles.member}>
                    <ThemedText style={styles.name}>{member.name}</ThemedText>
                    <Button
                      title="Allow back"
                      kind="secondary"
                      onPress={() => change('allow_back', member)}
                    />
                  </View>
                ))}
              </Card>
              <ThemedText type="small" themeColor="textSecondary">
                Only you can see this list. Someone you allow back still needs a new invite.
              </ThemedText>
            </>
          )}

          <ThemedText accessibilityRole="header" type="smallBold">
            Invite friends
          </ThemedText>
          <Card>
            <ThemedText selectable style={styles.code}>
              {invite.code}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Works until {new Date(invite.expires_at).toLocaleDateString()}
            </ThemedText>
          </Card>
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
  member: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  // Stays on the right when a long name pushes it to its own line.
  actions: { flexDirection: 'row', gap: Spacing.two, marginLeft: 'auto' },
  name: { fontWeight: 700 },
  code: { fontSize: 20, letterSpacing: 2 },
});
