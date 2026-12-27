const messages: [match: string, message: string][] = [
  ['invite_invalid', 'This invite has expired or isn’t valid. Ask your friend for a new one.'],
  ['not_a_member', 'You’re not in this group any more.'],
  ['not_the_owner', 'Only the group’s owner can do that.'],
  ['not_your_idea', 'This idea is no longer there.'],
  ['removed_from_group', 'The group’s owner removed you. Ask them to let you back in.'],
  ['nothing_to_report', 'This is no longer there, or you’ve already reported it.'],
  ['too_many_reports', 'You’ve sent a lot of reports today. Try again tomorrow, or email us.'],
  ['blocked_words', 'Some of those words aren’t allowed on Tacet. Please reword it.'],
  ['banned', 'Your account has been banned. You can contact us from tacetplans.com/support.'],
  ['idea_closed', 'This idea has just closed. If it became a plan, you’ll see it under Plans.'],
  ['plan_closed', 'This plan has started or been called off.'],
  ['slot_gone', 'One of those times has passed. Pick again.'],
  ['slot_count', 'Add between 1 and 10 times.'],
  ['slot_time', 'One of the times has already passed. Remove it and try again.'],
  ['too_many_interests', 'Keep it to 30 interests, each up to 50 characters.'],
  ['Token has expired or is invalid', 'That code is wrong or has expired.'],
  ['Invalid login credentials', 'That email or password is wrong.'],
  ['Unable to validate email', 'That doesn’t look like an email address.'],
  ['rate limit', 'Too many tries. Wait a while, then try again.'],
  ['For security purposes', 'Wait a moment before asking for another code.'],
  ['Network request failed', 'Can’t connect. Check your internet and try again.'],
  ['timed out', 'Can’t connect. Check your internet and try again.'],
  ['fetch', 'Can’t connect. Check your internet and try again.'],
];

/** Turns a Supabase error into something a person can act on. */
export function errorMessage(error: unknown): string {
  const text =
    error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  const found = messages.find(([match]) => text.toLowerCase().includes(match.toLowerCase()));
  if (!found) console.warn('Unexpected error:', text);
  return found?.[1] ?? 'Something went wrong. Please try again.';
}
