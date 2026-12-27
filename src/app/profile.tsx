import { router } from 'expo-router';
import { Linking } from 'react-native';

import { DeleteAccountButton } from '@/components/delete-account-button';
import { Button, Screen } from '@/components/form';
import { NameForm } from '@/components/name-form';
import { SettingsForm } from '@/components/settings-form';
import { SignOutButton } from '@/components/sign-out-button';
import { links } from '@/constants/links';

export default function Profile() {
  return (
    <Screen>
      <NameForm onSaved={() => router.back()} />
      <SettingsForm />
      <Button
        title="Help and contact"
        kind="secondary"
        onPress={() => Linking.openURL(links.support)}
      />
      <Button title="Privacy" kind="secondary" onPress={() => Linking.openURL(links.privacy)} />
      <Button title="Terms" kind="secondary" onPress={() => Linking.openURL(links.terms)} />
      <SignOutButton />
      <DeleteAccountButton />
    </Screen>
  );
}
