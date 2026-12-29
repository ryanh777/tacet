import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';

type Props = React.PropsWithChildren<{ text: string }>;

/** The large Tacet icon and a line of text, with any buttons below. */
export function EmptyState({ text, children }: Props) {
  const dark = useColorScheme() === 'dark';
  return (
    <View style={styles.box}>
      <Image
        source={
          dark
            ? require('@/assets/images/empty-dark.png')
            : require('@/assets/images/empty-light.png')
        }
        style={styles.art}
      />
      <ThemedText style={styles.text}>{text}</ThemedText>
      <View style={styles.buttons}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: 28, paddingTop: 72, paddingHorizontal: 16 },
  art: { width: 173, height: 173 },
  text: { fontSize: 18, lineHeight: 26, fontWeight: 600, textAlign: 'center' },
  buttons: { gap: 10 },
});
