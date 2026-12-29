import { Link, router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';

import { Card } from '@/components/card';
import { EmptyState } from '@/components/empty-state';
import { Button, ErrorText, Screen } from '@/components/form';
import { ProfileButton } from '@/components/header';
import { JoinInvite } from '@/components/join-invite';
import { ThemedText } from '@/components/themed-text';
import { AlternateGroup, Spacing, type Surface } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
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

  const newGroup = <Button title="New group" onPress={() => router.push('/new-group')} />;
  const joinGroup = (
    <Button title="Join with an invite" kind="secondary" onPress={() => router.push('/join')} />
  );

  return (
    <Screen>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Link href="/profile" asChild>
              <ProfileButton />
            </Link>
          ),
        }}
      />
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}
      {groups?.length === 0 && (
        <EmptyState text="You’re not in a group yet. Start one, or join with an invite from a friend.">
          {newGroup}
          {joinGroup}
        </EmptyState>
      )}
      {groups && groups.length > 0 && (
        <>
          <Link href="/plans" asChild>
            <Row title="All plans" surface="plan" />
          </Link>
          {permission === 'notAsked' && (
            <>
              <ThemedText themeColor="textSecondary">
                Hear about new ideas, and when a plan is on.
              </ThemedText>
              <Button title="Turn on notifications" kind="secondary" onPress={turnOn} />
            </>
          )}
          {groups.map((group, index) => (
            <Link
              key={group.id}
              href={{ pathname: '/group/[id]', params: { id: group.id } }}
              asChild>
              <Row title={group.name} alternate={index % 2 === 1} />
            </Link>
          ))}
        </>
      )}
      {(groups ? groups.length > 0 : error) && (
        <View style={styles.buttons}>
          <View style={styles.grow}>{newGroup}</View>
          <View style={styles.grow}>{joinGroup}</View>
        </View>
      )}
    </Screen>
  );
}

type RowProps = PressableProps & {
  title: string;
  surface?: Exclude<Surface, 'page'>;
  alternate?: boolean;
};

// Link passes its press handler and ref to this through asChild.
function Row({ title, surface = 'card', alternate, ...props }: RowProps) {
  const theme = useTheme(surface);
  const color = alternate ? AlternateGroup.text : theme.text;
  return (
    <Pressable testID={title} accessibilityRole="button" accessibilityLabel={title} {...props}>
      <Card
        surface={surface}
        style={[styles.row, alternate && { backgroundColor: AlternateGroup.background }]}>
        <ThemedText style={[styles.rowTitle, { color }]}>{title}</ThemedText>
        <SymbolView name="chevron.right" size={18} weight="bold" tintColor={color} />
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 80, paddingHorizontal: 22 },
  rowTitle: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: 800 },
  // Only for a row: in a column, iOS stretches it down the screen.
  grow: { flexGrow: 1 },
  // Side by side when they fit. Larger text sizes put them on two lines.
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
