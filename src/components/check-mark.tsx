import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import type { Surface } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** The circle beside a choice, filled in once it's picked. */
export function CheckMark({ checked, surface }: { checked: boolean; surface?: Surface }) {
  const theme = useTheme(surface);
  return (
    <View
      style={[
        styles.circle,
        checked
          ? { backgroundColor: theme.primary }
          : { borderWidth: 2, borderColor: theme.textSecondary },
      ]}>
      {checked && (
        <SymbolView name="checkmark" size={11} weight="heavy" tintColor={theme.primaryText} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
