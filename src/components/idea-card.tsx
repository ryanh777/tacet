import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { CheckMark } from '@/components/check-mark';
import { Button } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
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
    <Card tail>
      <ThemedText style={styles.title}>{idea.title}</ThemedText>
      {idea.place !== '' && (
        <ThemedText themeColor="textSecondary" style={styles.place}>
          {idea.place}
        </ThemedText>
      )}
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
                kind={going && !changed ? 'selected' : 'primary'}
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
          <View style={styles.footer}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.grow}>
              {picked.length === 0
                ? 'Pick the times that work for you.'
                : 'Your answer stays private unless this becomes a plan you’re on.'}
            </ThemedText>
            <Button
              title="Report"
              kind="text"
              disabled={busy}
              onPress={() =>
                router.push({ pathname: '/report', params: { ideaId: idea.id, name: idea.title } })
              }
            />
          </View>
        </>
      )}
    </Card>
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
      style={[
        styles.slot,
        { backgroundColor: checked ? theme.backgroundSelected : theme.backgroundElement },
      ]}>
      <CheckMark checked={checked} />
      <ThemedText style={[styles.grow, styles.slotText]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, lineHeight: 27, fontWeight: 800 },
  place: { marginTop: -Spacing.two },
  buttons: { flexDirection: 'row', gap: Spacing.two },
  footer: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  grow: { flex: 1 },
  slotText: { fontWeight: 700 },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    borderRadius: 23,
    paddingHorizontal: Spacing.three,
  },
});
