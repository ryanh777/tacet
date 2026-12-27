import { Link, router, Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Button, ErrorText, Screen } from '@/components/form';
import { JoinInvite } from '@/components/join-invite';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useOnFocus } from '@/hooks/use-on-focus';
import { errorMessage } from '@/lib/errors';
import { usePermission } from '@/lib/push';
import { clearPendingInvite, getPendingInvite } from '@/lib/pending-invite';
import { supabase } from '@/lib/supabase';

type Group = { id: string; name: string };

export default function Groups() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { permission, turnOn } = usePermission();

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('groups').select('id, name').order('name');
    if (error) setError(errorMessage(error));
    else {
      setError(null);
      setGroups(data);
    }
  }, []);

  useOnFocus(
    useCallback(() => {
      setInvite(getPendingInvite());
      load();
    }, [load])
  );

  if (invite) {
    return (
      <JoinInvite
        code={invite}
        onClose={() => {
          clearPendingInvite();
          setInvite(null);
        }}
      />
    );
  }

  return (
    <Screen>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Link href="/profile" asChild>
              <Pressable testID="Profile" accessibilityRole="button" style={styles.headerButton}>
                <ThemedText>Profile</ThemedText>
              </Pressable>
            </Link>
          ),
        }}
      />
      {groups && groups.length > 0 && (
        <Button title="All plans" onPress={() => router.push('/plans')} />
      )}
      {groups && groups.length > 0 && permission === 'notAsked' && (
        <>
          <ThemedText themeColor="textSecondary">
            Hear about new ideas, and when a plan is on.
          </ThemedText>
          <Button title="Turn on notifications" kind="secondary" onPress={turnOn} />
        </>
      )}
      {groups?.length === 0 && (
        <ThemedText themeColor="textSecondary">
          You’re not in a group yet. Start one, or join with an invite from a friend.
        </ThemedText>
      )}
      {groups?.map((group) => (
        <Link key={group.id} href={{ pathname: '/group/[id]', params: { id: group.id } }} asChild>
          <Pressable testID={group.name} accessibilityRole="button" accessibilityLabel={group.name}>
            <ThemedView type="backgroundElement" style={styles.row}>
              <ThemedText>{group.name}</ThemedText>
            </ThemedView>
          </Pressable>
        </Link>
      ))}
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}
      <Button title="New group" kind="secondary" onPress={() => router.push('/new-group')} />
      <Button title="Join with an invite" kind="secondary" onPress={() => router.push('/join')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { borderRadius: 12, padding: Spacing.three },
  headerButton: { paddingHorizontal: Spacing.two },
});
