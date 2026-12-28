import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Button, ErrorText, Field, Screen } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatSlot, tomorrowEvening } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

const MIN_PEOPLE = 3;
const MAX_PEOPLE = 100;
const MAX_SLOTS = 10;

export default function NewIdea() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme('card');
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [details, setDetails] = useState('');
  const [picked, setPicked] = useState(tomorrowEvening);
  const [slots, setSlots] = useState<number[]>([]);
  const [minPeople, setMinPeople] = useState(MIN_PEOPLE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addSlot() {
    // Whole minutes, so the same time can't be added twice.
    const time = Math.floor(picked.getTime() / 60_000) * 60_000;
    if (time <= Date.now()) {
      setError('Pick a time in the future.');
      return;
    }
    setError(null);
    setSlots([...new Set([...slots, time])].sort((a, b) => a - b));
  }

  async function post() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('post_idea', {
      p_group_id: id,
      p_title: title.trim(),
      p_place: place.trim(),
      p_details: details.trim(),
      p_slots: slots.map((time) => new Date(time).toISOString()),
      p_min_people: minPeople,
    });
    setBusy(false);
    if (error) setError(errorMessage(error));
    else router.back();
  }

  return (
    <Screen>
      <ThemedText themeColor="textSecondary">
        The group sees the idea, never who posted it. You count as going.
      </ThemedText>
      <Field
        label="Title"
        value={title}
        onChangeText={setTitle}
        placeholder="Bouldering, then tacos"
        maxLength={100}
      />
      <Field label="Place (optional)" value={place} onChangeText={setPlace} maxLength={200} />
      <Field
        label="Details (optional)"
        value={details}
        onChangeText={setDetails}
        maxLength={2000}
        multiline
        style={styles.details}
      />

      <ThemedText type="smallBold">Times</ThemedText>
      <Card>
        {slots.map((time) => (
          <View key={time} style={styles.row}>
            <ThemedText style={styles.grow}>{formatSlot(new Date(time))}</ThemedText>
            <Button
              title="Remove"
              kind="secondary"
              onPress={() => setSlots(slots.filter((slot) => slot !== time))}
            />
          </View>
        ))}
        {slots.length < MAX_SLOTS && (
          <>
            <DateTimePicker
              value={picked}
              mode="datetime"
              accentColor={theme.primary}
              minimumDate={new Date()}
              onValueChange={(_event, date) => setPicked(date)}
            />
            <Button title="Add this time" kind="secondary" onPress={addSlot} />
          </>
        )}
      </Card>

      <ThemedText type="smallBold">How many people does it need, including you?</ThemedText>
      <Card>
        <View style={styles.row}>
          <Button
            title="−"
            kind="secondary"
            disabled={minPeople <= MIN_PEOPLE}
            onPress={() => setMinPeople(minPeople - 1)}
          />
          <ThemedText style={styles.count}>{minPeople}</ThemedText>
          <Button
            title="+"
            kind="secondary"
            disabled={minPeople >= MAX_PEOPLE}
            onPress={() => setMinPeople(minPeople + 1)}
          />
        </View>
      </Card>

      <ErrorText>{error}</ErrorText>
      <Button
        title="Post idea"
        onPress={post}
        busy={busy}
        disabled={!title.trim() || slots.length === 0}
      />
      {slots.length === 0 && (
        <ThemedText type="small" themeColor="textSecondary">
          Add at least one time to post.
        </ThemedText>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  details: { minHeight: 90, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  grow: { flex: 1 },
  count: { fontSize: 22, lineHeight: 28, fontWeight: 800, minWidth: 32, textAlign: 'center' },
});
