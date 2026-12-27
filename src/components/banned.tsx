import { Linking } from 'react-native';

import { DeleteAccountButton } from '@/components/delete-account-button';
import { Button, Screen } from '@/components/form';
import { SignOutButton } from '@/components/sign-out-button';
import { ThemedText } from '@/components/themed-text';
import { links } from '@/constants/links';

export function Banned() {
  return (
    <Screen>
      <ThemedText>
        Your account has been banned for breaking Tacet’s terms. If you think that’s a mistake, get
        in touch.
      </ThemedText>
      <Button title="Contact us" onPress={() => Linking.openURL(links.support)} />
      <Button title="Terms" kind="secondary" onPress={() => Linking.openURL(links.terms)} />
      <SignOutButton />
      <DeleteAccountButton />
    </Screen>
  );
}
