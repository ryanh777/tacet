import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { Button, ErrorText, Field, Screen } from '@/components/form';
import { CheckMark } from '@/components/check-mark';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

// The server accepts only these.
const reasons = [
  ['abuse', 'Bullying or abuse'],
  ['threat', 'Threats or violence'],
  ['sexual', 'Sexual content'],
  ['hate', 'Hate speech'],
  ['spam', 'Spam'],
  ['other', 'Something else'],
] as const;

type Params = {
  /** The idea's title or the member's name. */
  name: string;
  ideaId?: string;
  /** Set when the idea has become a plan that you're on. */
  going?: string;
  groupId?: string;
  memberId?: string;
};

export default function Report() {
  const { name, ideaId, going, groupId, memberId } = useLocalSearchParams<Params>();
  const theme = useTheme('card');
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    const about = { p_reason: reason, p_note: note.trim() };
    const { error } = ideaId
      ? await supabase.rpc('report_idea', { p_idea_id: ideaId, ...about })
      : await supabase.rpc('report_member', { p_group_id: groupId, p_user_id: memberId, ...about });
    setBusy(false);
    if (error) {
      setError(errorMessage(error));
      return;
    }
    Alert.alert('Report sent', 'Thank you. We aim to look at every report within 24 hours.');
    router.back();
  }

  return (
    <Screen>
      <ThemedText>What’s wrong with “{name}”?</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Reports go to the person who runs Tacet, not to your group. Nobody in the group is told.
        {ideaId ? ' You won’t see this again after reporting it.' : ''}
      </ThemedText>
      {going === 'yes' && (
        <ThemedText type="small" themeColor="textSecondary">
          You’re on this plan, and your name will stay on it. To come off it, go back and tap “Back
          out” first.
        </ThemedText>
      )}
      {reasons.map(([value, label]) => {
        const checked = reason === value;
        return (
          <Pressable
            key={value}
            testID={label}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked }}
            onPress={() => setReason(value)}
            style={[
              styles.reason,
              { backgroundColor: checked ? theme.backgroundSelected : theme.background },
            ]}>
            <CheckMark checked={checked} surface="card" />
            <ThemedText style={[styles.label, { color: theme.text }]}>{label}</ThemedText>
          </Pressable>
        );
      })}
      <Field
        label="Anything to add? (optional)"
        value={note}
        onChangeText={setNote}
        maxLength={1000}
        multiline
        style={styles.note}
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Send report" onPress={send} busy={busy} disabled={!reason} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    borderRadius: 23,
    paddingHorizontal: Spacing.three,
  },
  label: { flex: 1, fontWeight: 700 },
  note: { minHeight: 90, textAlignVertical: 'top' },
});
