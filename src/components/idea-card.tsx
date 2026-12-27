import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatSlot } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import type { Idea, MyResponse } from '@/lib/ideas';
import { supabase } from '@/lib/supabase';

type Props = {
  idea: Idea;
  /** Your own answer, if you've given one. The app never gets anyone else's. */
  response?: MyResponse;
  /** Reloads the feed, which also shows any error: this card may be gone by then. */
  onChange: (error: string | null) => Promise<void>;
};

export function IdeaCard({ idea, response, onChange }: Props) {
  const saved = response?.slot_ids ?? [];
  const onlySlot = idea.time_slots.length === 1 ? [idea.time_slots[0].id] : [];
  const [picked, setPicked] = useState<string[]>(saved.length > 0 ? saved : onlySlot);
  const [busy, setBusy] = useState(false);

  const going = saved.length > 0;
  const changed = [...picked].sort().join() !== [...saved].sort().join();

  async function send(request: PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    const { error } = await request;
    await onChange(error ? errorMessage(error) : null);
    setBusy(false);
  }

  const respond = (slotIds: string[]) =>
    send(supabase.rpc('respond', { p_idea_id: idea.id, p_slot_ids: slotIds }));

  const confirmWithdraw = () =>
    Alert.alert('Withdraw this idea?', `“${idea.title}” will disappear for everyone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: () => send(supabase.rpc('withdraw_idea', { p_idea_id: idea.id })),
      },
    ]);

  const toggle = (id: string) =>
    setPicked(picked.includes(id) ? picked.filter((slot) => slot !== id) : [...picked, id]);

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText style={styles.title}>{idea.title}</ThemedText>
      {idea.place !== '' && <ThemedText themeColor="textSecondary">{idea.place}</ThemedText>}
      {idea.details !== '' && <ThemedText>{idea.details}</ThemedText>}
      <ThemedText type="small" themeColor="textSecondary">
        Happens if at least {idea.min_people} people can make the same time
      </ThemedText>

      {response?.is_mine ? (
        <>
          {idea.time_slots.map((slot) => (
            <ThemedText key={slot.id}>• {formatSlot(new Date(slot.starts_at))}</ThemedText>
          ))}
          <ThemedText type="small" themeColor="textSecondary">
            You posted this, so you’re in for every time. Only you can see that.
          </ThemedText>
          <Button title="Withdraw" kind="danger" onPress={confirmWithdraw} busy={busy} />
        </>
      ) : (
        <>
          {idea.time_slots.map((slot) => (
            <SlotOption
              key={slot.id}
              label={formatSlot(new Date(slot.starts_at))}
              checked={picked.includes(slot.id)}
              onPress={() => toggle(slot.id)}
            />
          ))}
          <View style={styles.buttons}>
            <View style={styles.grow}>
              <Button
                title={going ? (changed ? 'Update' : 'You’re in') : 'I’d go'}
                onPress={() => respond(picked)}
                busy={busy}
                disabled={picked.length === 0 || (going && !changed)}
              />
            </View>
            <View style={styles.grow}>
              <Button
                title="Not for me"
                kind="secondary"
                onPress={() => respond([])}
                disabled={busy}
              />
            </View>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {picked.length === 0
              ? 'Pick the times that work for you.'
              : 'Your answer stays private unless this becomes a plan you’re on.'}
          </ThemedText>
          <Button
            title="Report"
            kind="secondary"
            disabled={busy}
            onPress={() =>
              router.push({ pathname: '/report', params: { ideaId: idea.id, name: idea.title } })
            }
          />
        </>
      )}
    </ThemedView>
  );
}

type SlotOptionProps = { label: string; checked: boolean; onPress: () => void };

function SlotOption({ label, checked, onPress }: SlotOptionProps) {
  const theme = useTheme();
  return (
    <Pressable
      testID={label}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={onPress}
      style={[styles.slot, { backgroundColor: theme.backgroundSelected }]}>
      <ThemedText>{checked ? '✓' : '○'}</ThemedText>
      <ThemedText style={styles.grow}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  title: { fontSize: 20, lineHeight: 26, fontWeight: 600 },
  buttons: { flexDirection: 'row', gap: Spacing.two },
  grow: { flex: 1 },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
  },
});
