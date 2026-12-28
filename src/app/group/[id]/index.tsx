import { Link, router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { Button, ErrorText, Screen } from '@/components/form';
import { MembersButton } from '@/components/header';
import { IdeaCard } from '@/components/idea-card';
import { PlanCard } from '@/components/plan-card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useOnFocus } from '@/hooks/use-on-focus';
import { errorMessage } from '@/lib/errors';
import { loadFeed, type Feed, type Idea } from '@/lib/ideas';
import { useSession } from '@/lib/session';

const NO_IDEAS = 'No open ideas. Post one: nobody will see it was you.';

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

  const newIdea = (
    <Button
      title="New idea"
      onPress={() => router.push({ pathname: '/group/[id]/new-idea', params: { id } })}
    />
  );
  // The large icon is for a page with nothing else on it.
  const empty = feed?.plans.length === 0 && open.length === 0;

  return (
    <Screen onRefresh={load}>
      <Stack.Screen
        options={{
          title: feed?.groupName ?? '',
          headerRight: () => (
            <Link href={{ pathname: '/group/[id]/members', params: { id } }} asChild>
              <MembersButton />
            </Link>
          ),
        }}
      />
      <ErrorText>{notice}</ErrorText>
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}

      {feed?.plans.map((plan) => (
        <PlanCard key={plan.id} plan={plan} userId={userId} onChange={afterChange} />
      ))}

      {feed && (
        <>
          {empty ? (
            <EmptyState text={NO_IDEAS}>{newIdea}</EmptyState>
          ) : (
            <View style={styles.row}>
              <ThemedText accessibilityRole="header" type="heading">
                Ideas
              </ThemedText>
              {newIdea}
            </View>
          )}
          {!empty && open.length === 0 && <ThemedText>{NO_IDEAS}</ThemedText>}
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
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
});
