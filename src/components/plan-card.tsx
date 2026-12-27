import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { formatSlot } from '@/lib/dates';
import type { Plan } from '@/lib/ideas';

export function PlanCard({ plan, userId }: { plan: Plan; userId: string | null }) {
  const names = plan.attendees.map((a) => (a.id === userId ? `${a.name} (you)` : a.name));
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText style={styles.title}>{plan.title}</ThemedText>
      <ThemedText>{formatSlot(new Date(plan.startsAt))}</ThemedText>
      {plan.place !== '' && <ThemedText themeColor="textSecondary">{plan.place}</ThemedText>}
      {plan.details !== '' && <ThemedText>{plan.details}</ThemedText>}
      <ThemedText>Going: {names.join(', ')}</ThemedText>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  title: { fontSize: 20, lineHeight: 26, fontWeight: 600 },
});
