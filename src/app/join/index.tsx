import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Field, Screen } from '@/components/form';
import { parseInvite } from '@/lib/invite-code';

export default function EnterInvite() {
  const [text, setText] = useState('');
  const code = parseInvite(text);

  return (
    <Screen>
      <Field
        label="Invite link or code"
        value={text}
        onChangeText={setText}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
      />
      <Button
        title="Continue"
        disabled={!code}
        onPress={() => router.replace({ pathname: '/join/[code]', params: { code } })}
      />
    </Screen>
  );
}
