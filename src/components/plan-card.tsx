import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Button } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { formatSlot } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import type { Plan } from '@/lib/plans';
import { supabase } from '@/lib/supabase';

type Props = {
  plan: Plan;
  userId: string | null;
  /** Shown when the list mixes several groups. */
  showGroup?: boolean;
  /** Reloads the list and shows any error. */
  onChange: (error: string | null) => Promise<void>;
};

export function PlanCard({ plan, userId, showGroup, onChange }: Props) {
  const [busy, setBusy] = useState(false);
  // Read once, when the card first appears. The server has the final say.
  const [openedAt] = useState(Date.now);

  const me = plan.attendees.find((a) => a.id === userId);
  const waitingFor = plan.attendees.filter((a) => a.asked && a !== me).map((a) => a.name);
  const names = plan.attendees.map((a) => (a === me ? `${a.name} (you)` : a.name));
  const open = !plan.calledOff && Date.parse(plan.startsAt) > openedAt;

  async function send(action: 'join_plan' | 'back_out' | 'still_in') {
    setBusy(true);
    const { error } = await supabase.rpc(action, { p_idea_id: plan.id });
    await onChange(error ? errorMessage(error) : null);
    setBusy(false);
  }

  const confirmBackOut = () =>
    Alert.alert(
      'Back out of this plan?',
      plan.attendees.length <= 2
        ? 'Only one person would be left, so the plan will be called off.'
        : 'Your name will come off the list, so the group will notice.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Back out', style: 'destructive', onPress: () => send('back_out') },
      ]
    );

  return (
    <Card surface="plan" style={styles.card}>
      {open && !plan.attendees.some((a) => a.asked) && (
        <ThemedText style={styles.on}>It’s on</ThemedText>
      )}
      <ThemedText style={styles.title}>{plan.title}</ThemedText>
      {showGroup && <ThemedText themeColor="textSecondary">{plan.groupName}</ThemedText>}
      <ThemedText style={styles.strong}>{formatSlot(new Date(plan.startsAt))}</ThemedText>
      {plan.place !== '' && <ThemedText themeColor="textSecondary">{plan.place}</ThemedText>}
      {plan.details !== '' && <ThemedText>{plan.details}</ThemedText>}

      {plan.calledOff ? (
        <ThemedText style={styles.strong}>Called off: too many people dropped out.</ThemedText>
      ) : (
        <ThemedText>Going: {names.join(', ')}</ThemedText>
      )}

      {open && me?.asked && (
        <>
          <ThemedText style={styles.strong}>
            Several people have dropped out. Are you still in?
          </ThemedText>
          <View style={styles.buttons}>
            <View style={styles.grow}>
              <Button title="Still in" onPress={() => send('still_in')} busy={busy} />
            </View>
            <View style={styles.grow}>
              <Button title="I’m out" kind="danger" onPress={confirmBackOut} disabled={busy} />
            </View>
          </View>
        </>
      )}
      {open && waitingFor.length > 0 && (
        <ThemedText type="small" themeColor="textSecondary">
          Checking it’s still on. Waiting for {waitingFor.join(', ')}.
        </ThemedText>
      )}
      {open && !me && <Button title="Join" onPress={() => send('join_plan')} busy={busy} />}
      <View style={styles.footer}>
        {open && me && !me.asked ? (
          <Button title="Back out" kind="underlined" onPress={confirmBackOut} busy={busy} />
        ) : (
          <View />
        )}
        <Button
          title="Report"
          kind="text"
          disabled={busy}
          onPress={() =>
            router.push({
              pathname: '/report',
              params: { ideaId: plan.id, name: plan.title, going: open && me ? 'yes' : 'no' },
            })
          }
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.one },
  on: { fontSize: 15, lineHeight: 20, fontWeight: 800 },
  title: { fontSize: 25, lineHeight: 30, fontWeight: 800 },
  strong: { fontWeight: 700 },
  buttons: { flexDirection: 'row', gap: Spacing.two, marginVertical: Spacing.one },
  footer: { flexDirection: 'row', justifyContent: 'space-between' },
  grow: { flex: 1 },
});
