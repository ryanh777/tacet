import { supabase } from '@/lib/supabase';

export type Idea = {
  id: string;
  title: string;
  details: string;
  place: string;
  min_people: number;
  time_slots: { id: string; starts_at: string }[];
};

/** No slots means "Not for me". */
export type MyResponse = { idea_id: string; is_mine: boolean; slot_ids: string[] };

export type Plan = {
  id: string;
  title: string;
  details: string;
  place: string;
  startsAt: string;
  attendees: { id: string; name: string }[];
};

export type Feed = { groupName: string; plans: Plan[]; ideas: Idea[]; responses: MyResponse[] };

type PlanRow = {
  idea_id: string;
  starts_at: string;
  ideas: { title: string; details: string; place: string };
  attendees: { user_id: string; profiles: { name: string } }[];
};

// Keep a plan on screen while it's happening.
const PLAN_VISIBLE_HOURS = 12;

/** Loads one group's plans, open ideas and your own answers. Throws if anything fails. */
export async function loadFeed(groupId: string): Promise<Feed> {
  const now = Date.now();
  const [group, plans, ideas, responses] = await Promise.all([
    supabase.from('groups').select('name').eq('id', groupId).maybeSingle(),
    supabase
      .from('plans')
      .select(
        'idea_id, starts_at, ideas(title, details, place), attendees(user_id, profiles(name))'
      )
      .eq('group_id', groupId)
      .gt('starts_at', new Date(now - PLAN_VISIBLE_HOURS * 3_600_000).toISOString())
      .order('starts_at')
      .overrideTypes<PlanRow[], { merge: false }>(),
    supabase
      .from('ideas')
      .select('id, title, details, place, min_people, time_slots(id, starts_at), plans(idea_id)')
      .eq('group_id', groupId)
      .is('plans', null)
      .gt('time_slots.starts_at', new Date(now).toISOString())
      .order('starts_at', { referencedTable: 'time_slots' })
      .order('expires_at')
      .order('id')
      .overrideTypes<Idea[], { merge: false }>(),
    supabase.rpc('my_responses', { p_group_id: groupId }),
  ]);
  const failed = group.error ?? plans.error ?? ideas.error ?? responses.error;
  if (failed) throw failed;
  if (!group.data) throw new Error('not_a_member');

  return {
    groupName: group.data.name,
    plans: (plans.data ?? []).map((row) => ({
      id: row.idea_id,
      startsAt: row.starts_at,
      ...row.ideas,
      attendees: row.attendees
        .map((a) => ({ id: a.user_id, name: a.profiles.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    })),
    ideas: ideas.data ?? [],
    responses: responses.data ?? [],
  };
}
