import { Screen } from '@/components/form';
import { NameForm } from '@/components/name-form';
import { SignOutButton } from '@/components/sign-out-button';
import { ThemedText } from '@/components/themed-text';

export default function YourName() {
  return (
    <Screen>
      <ThemedText>What should your friends see? Only people in your groups can see it.</ThemedText>
      <NameForm />
      <SignOutButton />
    </Screen>
  );
}
