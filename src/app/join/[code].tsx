import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { JoinInvite } from '@/components/join-invite';
import { parseInvite } from '@/lib/invite-code';
import { savePendingInvite } from '@/lib/pending-invite';
import { useSession } from '@/lib/session';

/** Opened by https://tacetplans.com/join/CODE or tacet://join/CODE, or from the "Join with an invite" screen. */
export default function JoinRoute() {
  const code = parseInvite(useLocalSearchParams<{ code: string }>().code);
  const { status } = useSession();

  if (status !== 'ready') return <JoinLater code={code} signedOut={status === 'signedOut'} />;
  return <JoinInvite key={code} code={code} />;
}

/** Keeps the invite for the Groups screen to show once sign-in is finished. */
function JoinLater({ code, signedOut }: { code: string; signedOut: boolean }) {
  useEffect(() => {
    savePendingInvite(code);
    router.dismissTo(signedOut ? '/sign-in' : '/your-name');
  }, [code, signedOut]);
  return null;
}
