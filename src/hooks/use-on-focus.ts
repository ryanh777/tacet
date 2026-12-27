import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';

/**
 * Runs a callback each time the screen is shown, including when coming back to it.
 * Expo Router's useFocusEffect can miss a screen revealed by Stack.Protected, such as
 * Groups straight after sign-in. Wrap the callback in useCallback.
 */
export function useOnFocus(callback: () => void) {
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) callback();
  }, [focused, callback]);
}
