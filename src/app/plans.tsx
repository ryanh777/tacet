import { useCallback, useState } from 'react';

import { Button, ErrorText, Screen } from '@/components/form';
import { PlanCard } from '@/components/plan-card';
import { ThemedText } from '@/components/themed-text';
import { useOnFocus } from '@/hooks/use-on-focus';
import { errorMessage } from '@/lib/errors';
import { loadPlans, type Plan } from '@/lib/plans';
import { useSession } from '@/lib/session';

/** Upcoming plans from all your groups, soonest first. */
export default function Plans() {
  const { userId } = useSession();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  /** Why the list couldn't load. */
  const [error, setError] = useState<string | null>(null);
  /** Why your last tap didn't go through. */
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPlans(await loadPlans());
      setError(null);
    } catch (error) {
      setError(errorMessage(error));
    }
  }, []);

  useOnFocus(load);

  async function afterChange(problem: string | null) {
    setNotice(problem);
    await load();
  }

  return (
    <Screen onRefresh={load}>
      <ErrorText>{notice}</ErrorText>
      <ErrorText>{error}</ErrorText>
      {error && <Button title="Try again" kind="secondary" onPress={load} />}
      {plans?.length === 0 && (
        <ThemedText themeColor="textSecondary">
          No plans yet. An idea becomes a plan when enough people can make the same time.
        </ThemedText>
      )}
      {plans?.map((plan) => (
        <PlanCard key={plan.id} plan={plan} userId={userId} showGroup onChange={afterChange} />
      ))}
    </Screen>
  );
}
