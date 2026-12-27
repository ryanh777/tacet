import * as Notifications from 'expo-notifications';
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

/**
 * Runs a callback each time the screen is shown: when coming back to it, when the app
 * returns to the front, and when a notification arrives while it's open.
 * Expo Router's useFocusEffect can miss a screen revealed by Stack.Protected, such as
 * Groups straight after sign-in. Wrap the callback in useCallback.
 */
export function useOnFocus(callback: () => void) {
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    callback();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') callback();
    });
    const received = Notifications.addNotificationReceivedListener(() => callback());
    return () => {
      appState.remove();
      received.remove();
    };
  }, [focused, callback]);
}
