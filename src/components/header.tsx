import { Image } from 'expo-image';
import type { NativeStackHeaderProps } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

// The row has a fixed height, so very large text sizes stop growing here.
const MAX_FONT_SCALE = 1.2;
const TITLE_SIZE = 28;
const MIN_TITLE_SIZE = 21;

/** Replaces the system header, which can't center a title this large beside its buttons. */
export function Header({ back, options, navigation }: NativeStackHeaderProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={styles.row}>
        <Title>{options.title ?? ''}</Title>
        {back ? (
          <Pressable
            testID="Back"
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <SymbolView
              name="chevron.left"
              size={22}
              weight="semibold"
              tintColor={theme.text}
            />
          </Pressable>
        ) : (
          <View />
        )}
        {options.headerRight?.({ canGoBack: !!back })}
      </View>
    </View>
  );
}

/**
 * Long group names shrink from 28 to 21 before they're cut off. React Native can shrink text
 * by itself, but on iOS it ignores minimumFontScale and carries on until it can't be read.
 */
function Title({ children }: { children: string }) {
  const [space, setSpace] = useState(0);
  const [widest, setWidest] = useState(0);
  const [narrowest, setNarrowest] = useState(0);

  // Letters sit further apart at small sizes, so the width at one size doesn't give the
  // width at another. In between the two that are measured, it's close to a straight line.
  let fontSize = TITLE_SIZE;
  if (narrowest > space) fontSize = MIN_TITLE_SIZE;
  else if (widest > space) {
    const share = (space - narrowest) / (widest - narrowest);
    fontSize = Math.floor(MIN_TITLE_SIZE + share * (TITLE_SIZE - MIN_TITLE_SIZE));
  }

  const copy = (size: number, onWidth: (width: number) => void) => (
    <ThemedText
      type="heading"
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      onLayout={(event) => onWidth(event.nativeEvent.layout.width)}
      style={{ fontSize: size }}>
      {children}
    </ThemedText>
  );

  return (
    <View
      pointerEvents="none"
      style={styles.titleBox}
      onLayout={(event) => setSpace(event.nativeEvent.layout.width)}>
      {/* Unseen copies with room to spare, to find out how wide the title is. */}
      <View style={styles.measure} accessibilityElementsHidden>
        {copy(TITLE_SIZE, setWidest)}
        {copy(MIN_TITLE_SIZE, setNarrowest)}
      </View>
      <ThemedText
        accessibilityRole="header"
        type="heading"
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={[styles.title, { fontSize }]}>
        {children}
      </ThemedText>
    </View>
  );
}

// Link passes its press handler and ref to these through asChild.
export function ProfileButton(props: PressableProps) {
  return (
    <Pressable testID="Profile" accessibilityRole="button" {...props} style={styles.textButton}>
      <ThemedText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.action}>
        Profile
      </ThemedText>
    </Pressable>
  );
}

export function MembersButton(props: PressableProps) {
  const theme = useTheme();
  return (
    <Pressable
      testID="Members"
      accessibilityRole="button"
      accessibilityLabel="Members"
      {...props}
      style={[styles.circle, { backgroundColor: theme.backgroundElement }]}>
      <Image source={require('@/assets/images/members.png')} style={styles.symbol} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    height: 44,
    marginHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // As far in on both sides, whatever the buttons are, so the title stays in the middle.
  titleBox: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 52,
    right: 52,
    justifyContent: 'center',
  },
  title: { textAlign: 'center' },
  measure: { position: 'absolute', width: 2000, alignItems: 'flex-start', opacity: 0 },
  back: { width: 44, height: 44, justifyContent: 'center', marginLeft: -Spacing.one },
  pressed: { opacity: 0.5 },
  textButton: { height: 44, justifyContent: 'center' },
  action: { fontWeight: 700 },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  symbol: { width: 24, height: 24 },
});
