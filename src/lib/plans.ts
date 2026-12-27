import { supabase } from '@/lib/supabase';

export type Attendee = {
  id: string;
  name: string;
  /** Has been asked whether the plan is still on, and hasn't answered yet. */
  asked: boolean;
};

export type Plan = {
  id: string;
  title: string;
  details: string;
  place: string;
  groupName: string;
  startsAt: string;
  calledOff: boolean;
  /** Sorted by name. */
  attendees: Attendee[];
};

type PlanRow = {
  idea_id: string;
  starts_at: string;
  called_off: boolean;
  ideas: { title: string; details: string; place: string };
  groups: { name: string };
  attendees: { user_id: string; asked: boolean; profiles: { name: string } }[];
};

// Keep a plan on screen while it's happening.
const VISIBLE_HOURS = 12;

/** Loads one group's plans, or every group's if no id is given. Throws if it fails. */
export async function loadPlans(groupId?: string): Promise<Plan[]> {
  let query = supabase
    .from('plans')
    .select(
      `idea_id, starts_at, called_off, groups(name), ideas(title, details, place),
       attendees(user_id, asked, profiles(name))`
    )
    .gt('starts_at', new Date(Date.now() - VISIBLE_HOURS * 3_600_000).toISOString());
  if (groupId) query = query.eq('group_id', groupId);

  const { data, error } = await query
    .order('starts_at')
    .order('idea_id')
    .overrideTypes<PlanRow[], { merge: false }>();
  if (error) throw error;

  return data.map((row) => ({
    id: row.idea_id,
    startsAt: row.starts_at,
    calledOff: row.called_off,
    groupName: row.groups.name,
    ...row.ideas,
    attendees: row.attendees
      .map((a) => ({ id: a.user_id, name: a.profiles.name, asked: a.asked }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}
