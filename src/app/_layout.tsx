import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Banned } from '@/components/banned';
import { Button, ErrorText, Screen } from '@/components/form';
import { Header } from '@/components/header';
import { useTheme } from '@/hooks/use-theme';
import { useNotifications } from '@/lib/push';
import { SessionProvider, useSession } from '@/lib/session';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const theme = useTheme();
  // Both modes have a dark background, so both start from the dark theme.
  const navigationTheme = {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      background: theme.background,
      card: theme.background,
      text: theme.text,
    },
  };
  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style="light" />
      <SessionProvider>
        <Screens />
      </SessionProvider>
    </ThemeProvider>
  );
}

function Screens() {
  const { status, error, userId, reload } = useSession();
  useNotifications(status === 'ready', userId);

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null;
  if (status === 'error') {
    return (
      <Screen>
        <ErrorText>{error}</ErrorText>
        <Button title="Try again" onPress={reload} />
      </Screen>
    );
  }

  if (status === 'banned') return <Banned />;

  // A guard decides which screens can open. When it changes, for example after
  // signing in, Expo Router moves to a screen that is allowed.
  return (
    // The stack calls `header` as a function, so passing Header itself would break its hooks.
    <Stack screenOptions={{ header: (props) => <Header {...props} /> }}>
      <Stack.Protected guard={status === 'ready'}>
        <Stack.Screen name="index" options={{ title: 'Groups' }} />
        <Stack.Screen name="plans" options={{ title: 'Plans' }} />
        <Stack.Screen name="new-group" options={{ title: 'New group' }} />
        <Stack.Screen name="group/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="group/[id]/members" options={{ title: 'Members' }} />
        <Stack.Screen name="group/[id]/new-idea" options={{ title: 'New idea' }} />
        <Stack.Screen name="report" options={{ title: 'Report' }} />
        <Stack.Screen name="profile" options={{ title: 'Profile' }} />
        <Stack.Screen name="join/index" options={{ title: 'Join a group' }} />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="sign-in" options={{ title: 'Sign in' }} />
      </Stack.Protected>
      <Stack.Protected guard={status === 'needsName'}>
        <Stack.Screen name="your-name" options={{ title: 'Your name' }} />
      </Stack.Protected>
      {/* Always open, so an invite tapped while signed out can be remembered. */}
      <Stack.Screen name="join/[code]" options={{ title: 'Join a group' }} />
    </Stack>
  );
}
