import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { IosAuthorizationStatus } from 'expo-notifications';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { supabase } from '@/lib/supabase';

// Without this, iOS shows nothing while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type Permission = 'unknown' | 'notAsked' | 'on' | 'off';

async function readPermission(): Promise<Permission> {
  const { ios } = await Notifications.getPermissionsAsync();
  switch (ios?.status) {
    case IosAuthorizationStatus.AUTHORIZED:
    case IosAuthorizationStatus.PROVISIONAL:
    case IosAuthorizationStatus.EPHEMERAL:
      return 'on';
    case IosAuthorizationStatus.DENIED:
      return 'off';
    default:
      return 'notAsked';
  }
}

// The address Expo's push service uses for this phone.
let currentToken: string | null = null;

/** Tells the server where to send this person's notifications, if they're allowed. */
async function registerPhone() {
  const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId || (await readPermission()) !== 'on') return;
  try {
    // Apple has separate push servers for development and production. The library tells
    // them apart by the app's signing profile, which simulator builds don't have.
    const simulator =
      (await Application.getIosApplicationReleaseTypeAsync()) ===
      Application.ApplicationReleaseType.SIMULATOR;
    const { data: token } = await Notifications.getExpoPushTokenAsync({
      projectId,
      development: simulator || undefined,
    });
    // Otherwise the library registers the simulator again later, as production.
    if (simulator) await Notifications.setAutoServerRegistrationEnabledAsync(false);
    const { error } = await supabase.rpc('register_push_token', { p_token: token });
    if (error) throw error;
    currentToken = token;
  } catch (error) {
    // Offline, for example. It's tried again each time the app comes to the front.
    console.warn('Could not register for notifications:', error);
  }
}

/** Stops notifications for the person signing out. Call it before signing out. */
export async function unregisterPhone() {
  const token = currentToken;
  currentToken = null;
  // Works offline, so the phone goes quiet even if the server can't be told.
  await Notifications.unregisterForNotificationsAsync().catch(() => {});
  if (!token) return;
  await Promise.race([
    supabase.rpc('remove_push_token', { p_token: token }),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}

/** Whether iOS lets the app notify, kept up to date when returning from Settings. */
export function usePermission() {
  const [permission, setPermission] = useState<Permission>('unknown');

  useEffect(() => {
    const read = () => readPermission().then(setPermission);
    read();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => subscription.remove();
  }, []);

  // iOS shows its question only once. After that, only Settings can change the answer.
  const turnOn = useCallback(async () => {
    if ((await readPermission()) === 'off') {
      await Linking.openSettings();
      return;
    }
    await Notifications.requestPermissionsAsync();
    setPermission(await readPermission());
    await registerPhone();
  }, []);

  return { permission, turnOn };
}

/** Registers this phone and opens the right group when a notification is tapped. */
export function useNotifications(ready: boolean, userId: string | null) {
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!ready || !userId) return;
    registerPhone();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !currentToken) registerPhone();
    });
    return () => subscription.remove();
  }, [ready, userId]);

  useEffect(() => {
    if (!ready || !response) return;
    const url = response.notification.request.content.data?.url;
    Notifications.clearLastNotificationResponse();
    const groupId = typeof url === 'string' && /^\/group\/([0-9a-f-]{36})$/.exec(url)?.[1];
    if (groupId) router.navigate({ pathname: '/group/[id]', params: { id: groupId } });
  }, [ready, response]);
}
