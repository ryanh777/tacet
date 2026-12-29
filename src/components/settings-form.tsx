import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { Card } from '@/components/card';
import { Button, ErrorText, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/errors';
import { usePermission } from '@/lib/push';
import { supabase } from '@/lib/supabase';

type Settings = {
  interests: string[];
  notify_ideas: boolean;
  notify_plans: boolean;
  notify_changes: boolean;
};

const kinds = [
  ['notify_ideas', 'New ideas'],
  ['notify_plans', 'New plans'],
  ['notify_changes', 'Drop-outs and cancellations'],
] as const;

export function SettingsForm() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [interests, setInterests] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const theme = useTheme();
  const { permission, turnOn } = usePermission();

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_settings').single<Settings>();
    if (error) {
      setError(errorMessage(error));
      return;
    }
    setError(null);
    setSettings(data);
    setInterests(data.interests.join(', '));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the request
    load();
  }, [load]);

  async function save(next: Settings) {
    const previous = settings;
    setSettings(next);
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('save_settings', {
      p_interests: next.interests,
      p_notify_ideas: next.notify_ideas,
      p_notify_plans: next.notify_plans,
      p_notify_changes: next.notify_changes,
    });
    setBusy(false);
    if (error) {
      setSettings(previous);
      setError(errorMessage(error));
    }
  }

  if (!settings) {
    return (
      <>
        <ErrorText>{error}</ErrorText>
        {error && <Button title="Try again" kind="secondary" onPress={load} />}
      </>
    );
  }

  const typed = interests.split(',').map((i) => i.trim()).filter(Boolean);

  return (
    <>
      <Field
        label="Interests"
        value={interests}
        onChangeText={setInterests}
        placeholder="Climbing, films, board games"
      />
      <ThemedText type="small" themeColor="textSecondary">
        Separate them with commas. Only you can see them.
      </ThemedText>
      <Button
        title="Save interests"
        kind="secondary"
        busy={busy}
        disabled={typed.join() === settings.interests.join()}
        onPress={() => save({ ...settings, interests: typed })}
      />
      <ThemedText type="smallBold">Notifications</ThemedText>
      {(permission === 'notAsked' || permission === 'off') && (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {permission === 'off'
              ? 'Notifications are off for Tacet in your iPhone’s Settings.'
              : 'Notifications aren’t on yet.'}
          </ThemedText>
          <Button
            title={permission === 'off' ? 'Open Settings' : 'Turn on notifications'}
            onPress={turnOn}
          />
        </>
      )}
      <Card>
        {kinds.map(([key, label]) => (
          <View key={key} style={styles.row}>
            <ThemedText style={styles.label}>{label}</ThemedText>
            <Switch
              testID={label}
              accessibilityLabel={label}
              value={settings[key]}
              disabled={busy}
              trackColor={{ true: theme.selected }}
              onValueChange={(value) => save({ ...settings, [key]: value })}
            />
          </View>
        ))}
      </Card>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  label: { flex: 1, fontWeight: 700 },
});
