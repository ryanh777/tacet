import { Link, router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Button, ErrorText, Screen } from '@/components/form';
import { IdeaCard } from '@/components/idea-card';
import { PlanCard } from '@/components/plan-card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useOnFocus } from '@/hooks/use-on-focus';
import { errorMessage } from '@/lib/errors';
import { loadFeed, type Feed, type Idea } from '@/lib/ideas';
import { useSession } from '@/lib/session';

export default function GroupFeed() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId } = useSession();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [showPassed, setShowPassed] = useState(false);
  /** Why the feed couldn't load. */
  const [error, setError] = useState<string | null>(null);
  /** Why your last answer or withdrawal didn't go through. */
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setFeed(await loadFeed(id));
      setError(null);
    } catch (error) {
      setError(errorMessage(error));
    }
  }, [id]);

  useOnFocus(load);

  async function afterChange(problem: string | null) {
    setNotice(problem);
    await load();
  }

  const responseTo = (idea: Idea) => feed?.responses.find((r) => r.idea_id === idea.id);
  const isPassed = (idea: Idea) => responseTo(idea)?.slot_ids.length === 0;
  const passed = feed?.ideas.filter(isPassed) ?? [];
  const open = feed?.ideas.filter((idea) => !isPassed(idea)) ?? [];

  const card = (idea: Idea) => {
    const response = responseTo(idea);
    // The key resets the ticked times whenever the saved answer changes.
    const key = `${idea.id}:${response?.slot_ids.join() ?? 'none'}`;
    return <IdeaCard key={key} idea={idea} response={response} onChange={afterChange} />;
  };

  return (
    <Screen onRefresh={load}>
      <Stack.Screen
        options={{
          title: feed?.groupName ?? '',
          headerRight: () => (
            <Link href={{ pathname: '/group/[id]/members', params: { id } }} asChild>
              <Pressable testID="Members" accessibilityRole="button" style={styles.headerButton}>
                <ThemedText>Members</ThemedText>
              </Pressable>
            </Link>
          ),
        }}
      />
      <Button
        title="New idea"
        onPress={() => router.push({ pathname: '/group/[id]/new-idea', params: { id } })}
      />
      <ErrorText>{notice}</ErrorText>
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}

      {feed && feed.plans.length > 0 && (
        <>
          <ThemedText accessibilityRole="header" style={styles.heading}>
            Plans
          </ThemedText>
          {feed.plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} userId={userId} onChange={afterChange} />
          ))}
        </>
      )}

      {feed && (
        <>
          <ThemedText accessibilityRole="header" style={styles.heading}>
            Ideas
          </ThemedText>
          {open.length === 0 && (
            <ThemedText themeColor="textSecondary">
              No open ideas. Post one: nobody will see it was you.
            </ThemedText>
          )}
          {open.map(card)}
          {passed.length > 0 && (
            <Button
              title={showPassed ? 'Hide ideas you passed on' : 'Show ideas you passed on'}
              kind="secondary"
              onPress={() => setShowPassed(!showPassed)}
            />
          )}
          {showPassed && passed.map(card)}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerButton: { paddingHorizontal: Spacing.two },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: 700 },
});
