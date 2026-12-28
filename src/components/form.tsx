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
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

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
        onRefresh && (
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.text} />
        )
      }>
      {children}
    </ScrollView>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  // Fields look like cards, so they stand out from the page.
  const theme = useTheme('card');
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        testID={label}
        accessibilityLabel={label}
        placeholderTextColor={theme.textSecondary}
        selectionColor={theme.primary}
        style={[styles.input, { color: theme.text, backgroundColor: theme.background }, style]}
        {...props}
      />
    </View>
  );
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  /**
   * "selected" shows an answer you've already given. "text" and "underlined" have no
   * background, for the smaller actions on a card.
   */
  kind?: 'primary' | 'secondary' | 'danger' | 'selected' | 'text' | 'underlined';
  busy?: boolean;
  disabled?: boolean;
};

export function Button({ title, onPress, kind = 'primary', busy, disabled }: ButtonProps) {
  const theme = useTheme();
  const plain = kind === 'text' || kind === 'underlined';
  const selected = kind === 'selected';
  // An outline, because fading the fill turns it grey against the violet.
  const outlined = disabled && !busy && !plain && !selected;
  const color = {
    primary: theme.primaryText,
    secondary: theme.secondaryText,
    danger: theme.danger,
    selected: theme.selectedText,
    text: theme.textSecondary,
    underlined: theme.text,
  }[kind];
  const fill = {
    primary: theme.primary,
    secondary: theme.secondary,
    danger: theme.secondary,
    selected: theme.selected,
    text: undefined,
    underlined: undefined,
  }[kind];
  return (
    <Pressable
      testID={title}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy, busy, selected: selected || undefined }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        plain ? styles.plain : styles.button,
        outlined
          ? { borderWidth: 2, borderColor: theme.secondary }
          : { backgroundColor: fill },
        plain && (pressed || disabled || busy) && styles.dimmed,
        !plain && pressed && styles.pressed,
      ]}>
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <ThemedText
          style={[
            plain ? styles.plainText : styles.buttonText,
            kind === 'underlined' && styles.underlined,
            { color: outlined ? theme.textSecondary : color },
          ]}>
          {selected ? `✓ ${title}` : title}
        </ThemedText>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  const theme = useTheme();
  if (!children) return null;
  return (
    <ThemedText accessibilityRole="alert" style={[styles.error, { color: theme.error }]}>
      {children}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.five,
    paddingBottom: Spacing.five,
    gap: 14,
  },
  field: { gap: Spacing.two },
  input: {
    borderRadius: 20,
    padding: Spacing.three,
    fontSize: 17,
    fontFamily: Fonts.rounded,
    fontWeight: 500,
  },
  button: {
    minHeight: 50,
    minWidth: 50,
    borderRadius: 25,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontWeight: 800, textAlign: 'center' },
  plain: { minHeight: 44, justifyContent: 'center' },
  plainText: { fontWeight: 700 },
  underlined: { fontWeight: 800, textDecorationLine: 'underline' },
  dimmed: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.97 }] },
  error: { fontWeight: 700 },
});
