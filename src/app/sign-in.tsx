import { useState } from 'react';
import { Linking } from 'react-native';

import { Button, ErrorText, Field, Screen } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { links } from '@/constants/links';
import { isDemoEmail } from '@/lib/demo';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const demo = isDemoEmail(email);

  async function sendCode() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
    setBusy(false);
    if (error) setError(errorMessage(error));
    else {
      setCode('');
      setSent(true);
    }
  }

  async function checkCode() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code.trim(),
      type: 'email',
    });
    setBusy(false);
    if (error) setError(errorMessage(error));
  }

  async function checkPassword() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError(errorMessage(error));
  }

  if (!sent) {
    return (
      <Screen>
        <ThemedText>We’ll email you a code. There’s no password.</ThemedText>
        <Field
          key="email"
          label="Email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          textContentType="emailAddress"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={demo ? undefined : sendCode}
        />
        {demo && (
          <Field
            key="password"
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType="password"
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={checkPassword}
          />
        )}
        <ErrorText>{error}</ErrorText>
        {demo ? (
          <Button title="Sign in" onPress={checkPassword} busy={busy} disabled={!password} />
        ) : (
          <Button title="Email me a code" onPress={sendCode} busy={busy} disabled={!email.trim()} />
        )}
        <ThemedText type="small" themeColor="textSecondary">
          By signing in you agree to the terms. Tacet has no tolerance for abusive content or
          people.
        </ThemedText>
        <Button title="Read the terms" kind="secondary" onPress={() => Linking.openURL(links.terms)} />
      </Screen>
    );
  }

  return (
    <Screen>
      <ThemedText>Enter the 6-digit code sent to {email.trim()}.</ThemedText>
      <Field
        key="code"
        label="Code"
        value={code}
        onChangeText={setCode}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        maxLength={6}
        autoFocus
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Sign in" onPress={checkCode} busy={busy} disabled={code.length !== 6} />
      <Button title="Send a new code" kind="secondary" onPress={sendCode} disabled={busy} />
      <Button
        title="Use a different email"
        kind="secondary"
        disabled={busy}
        onPress={() => {
          setSent(false);
          setError(null);
        }}
      />
    </Screen>
  );
}
