import { router } from 'expo-router';

import { Screen } from '@/components/form';
import { NameForm } from '@/components/name-form';
import { SettingsForm } from '@/components/settings-form';
import { SignOutButton } from '@/components/sign-out-button';

export default function Profile() {
  return (
    <Screen>
      <NameForm onSaved={() => router.back()} />
      <SettingsForm />
      <SignOutButton />
    </Screen>
  );
}
