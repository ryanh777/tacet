import { Link, router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { Button, ErrorText, Screen } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useOnFocus } from '@/hooks/use-on-focus';
import { formatSlot } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

type Idea = {
  id: string;
  title: string;
  details: string;
  place: string;
  min_people: number;
  time_slots: { id: string; starts_at: string }[];
};

export default function Ideas() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [groupName, setGroupName] = useState('');
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  // The server only ever says which ideas are your own, never whose the others are.
  const [myIds, setMyIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [group, ideas, mine] = await Promise.all([
      supabase.from('groups').select('name').eq('id', id).maybeSingle(),
      supabase
        .from('ideas')
        .select('id, title, details, place, min_people, time_slots(id, starts_at)')
        .eq('group_id', id)
        .gt('time_slots.starts_at', new Date().toISOString())
        .order('starts_at', { referencedTable: 'time_slots' })
        .order('expires_at')
        .order('id'),
      supabase.rpc('my_idea_ids', { p_group_id: id }),
    ]);
    const failed = group.error ?? ideas.error ?? mine.error;
    if (failed || !group.data) {
      setError(errorMessage(failed ?? { message: 'not_a_member' }));
      return;
    }
    setError(null);
    setGroupName(group.data.name);
    setIdeas(ideas.data);
    setMyIds(mine.data);
  }, [id]);

  useOnFocus(load);

  async function withdraw(ideaId: string) {
    const { error } = await supabase.rpc('withdraw_idea', { p_idea_id: ideaId });
    await load();
    if (error) setError(errorMessage(error));
  }

  const confirmWithdraw = (idea: Idea) =>
    Alert.alert('Withdraw this idea?', `“${idea.title}” will disappear for everyone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Withdraw', style: 'destructive', onPress: () => withdraw(idea.id) },
    ]);

  return (
    <Screen onRefresh={load}>
      <Stack.Screen
        options={{
          title: groupName,
          headerRight: () => (
            <Link href={{ pathname: '/group/[id]/members', params: { id } }} asChild>
              <Pressable testID="Members" accessibilityRole="button" style={styles.headerButton}>
                <ThemedText>Members</ThemedText>
              </Pressable>
            </Link>
          ),
        }}
      />
      <Button
        title="New idea"
        onPress={() => router.push({ pathname: '/group/[id]/new-idea', params: { id } })}
      />
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}
      {ideas?.length === 0 && (
        <ThemedText themeColor="textSecondary">
          No open ideas. Post one: nobody will see it was you.
        </ThemedText>
      )}
      {ideas?.map((idea) => (
        <ThemedView key={idea.id} type="backgroundElement" style={styles.card}>
          <ThemedText style={styles.title}>{idea.title}</ThemedText>
          {idea.place !== '' && <ThemedText themeColor="textSecondary">{idea.place}</ThemedText>}
          {idea.details !== '' && <ThemedText>{idea.details}</ThemedText>}
          {idea.time_slots.map((slot) => (
            <ThemedText key={slot.id}>• {formatSlot(new Date(slot.starts_at))}</ThemedText>
          ))}
          <ThemedText type="small" themeColor="textSecondary">
            Happens if at least {idea.min_people} people are in
          </ThemedText>
          {myIds.includes(idea.id) && (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                You posted this. Only you can see that.
              </ThemedText>
              <Button title="Withdraw" kind="danger" onPress={() => confirmWithdraw(idea)} />
            </>
          )}
        </ThemedView>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerButton: { paddingHorizontal: Spacing.two },
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  title: { fontSize: 20, lineHeight: 26, fontWeight: 600 },
});
