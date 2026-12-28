import { Image } from 'expo-image';
import type { NativeStackHeaderProps } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

// The row has a fixed height, so very large text sizes stop growing here.
const MAX_FONT_SCALE = 1.2;

/** Replaces the system header, which can't center a title this large beside its buttons. */
export function Header({ back, options, navigation }: NativeStackHeaderProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={styles.row}>
        <View pointerEvents="none" style={styles.titleBox}>
          {/* Long group names shrink from 28 to 21 before they're cut off. */}
          <ThemedText
            accessibilityRole="header"
            type="heading"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={styles.title}>
            {options.title}
          </ThemedText>
        </View>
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
