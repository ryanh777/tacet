import { useState, type PropsWithChildren } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const ACCENT = '#0A6CDB';

type ScreenProps = PropsWithChildren<{
  /** Turns on pull to refresh. */
  onRefresh?: () => Promise<void>;
}>;

export function Screen({ children, onRefresh }: ScreenProps) {
  const theme = useTheme();
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await onRefresh?.();
    setRefreshing(false);
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.screen}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh && <RefreshControl refreshing={refreshing} onRefresh={refresh} />
      }>
      {children}
    </ScrollView>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        testID={label}
        accessibilityLabel={label}
        placeholderTextColor={theme.textSecondary}
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.backgroundElement },
          style,
        ]}
        {...props}
      />
    </View>
  );
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  busy?: boolean;
  disabled?: boolean;
};

export function Button({ title, onPress, kind = 'primary', busy, disabled }: ButtonProps) {
  const theme = useTheme();
  const primary = kind === 'primary';
  const color = primary ? '#ffffff' : kind === 'danger' ? '#D93025' : theme.text;
  return (
    <Pressable
      testID={title}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: primary ? ACCENT : theme.backgroundElement },
        (pressed || disabled || busy) && styles.dimmed,
      ]}>
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <ThemedText style={[styles.buttonText, { color }]}>{title}</ThemedText>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <ThemedText accessibilityRole="alert" style={styles.error}>
      {children}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  screen: { padding: Spacing.four, gap: Spacing.three },
  field: { gap: Spacing.two },
  input: { borderRadius: 12, padding: Spacing.three, fontSize: 17 },
  button: {
    minHeight: 50,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontWeight: 600 },
  dimmed: { opacity: 0.5 },
  error: { color: '#D93025' },
});
