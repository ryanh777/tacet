import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedView } from '@/components/themed-view';
import { Spacing, type Surface } from '@/constants/theme';
import { SurfaceContext, useTheme } from '@/hooks/use-theme';

type Props = React.PropsWithChildren<{
  surface?: Exclude<Surface, 'page'>;
  /** Makes the card a speech bubble. Only ideas are. */
  tail?: boolean;
  style?: StyleProp<ViewStyle>;
}>;

export function Card({ surface = 'card', tail, style, children }: Props) {
  const theme = useTheme(surface);
  return (
    <SurfaceContext value={surface}>
      <View>
        <ThemedView style={[styles.card, style]}>{children}</ThemedView>
        {tail && <View style={[styles.tail, { borderTopColor: theme.background }]} />}
      </View>
    </SurfaceContext>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 28, padding: 20, gap: 10 },
  // Two borders of a box with no size meet on a diagonal, which draws the triangle.
  tail: {
    width: 0,
    height: 0,
    marginLeft: 28,
    // Overlaps the card a little, so no gap shows between them.
    marginTop: -1,
    marginBottom: Spacing.one,
    borderTopWidth: 26,
    borderRightWidth: 34,
    borderRightColor: 'transparent',
  },
});
