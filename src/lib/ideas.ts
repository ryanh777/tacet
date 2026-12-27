import { loadPlans, type Plan } from '@/lib/plans';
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

export type Feed = { groupName: string; plans: Plan[]; ideas: Idea[]; responses: MyResponse[] };

/** Loads one group's plans, open ideas and your own answers. Throws if anything fails. */
export async function loadFeed(groupId: string): Promise<Feed> {
  const [group, plans, ideas, responses] = await Promise.all([
    supabase.from('groups').select('name').eq('id', groupId).maybeSingle(),
    loadPlans(groupId),
    supabase
      .from('ideas')
      .select('id, title, details, place, min_people, time_slots(id, starts_at), plans(idea_id)')
      .eq('group_id', groupId)
      .is('plans', null)
      .gt('time_slots.starts_at', new Date().toISOString())
      .order('starts_at', { referencedTable: 'time_slots' })
      .order('expires_at')
      .order('id')
      .overrideTypes<Idea[], { merge: false }>(),
    supabase.rpc('my_responses', { p_group_id: groupId }),
  ]);
  const failed = group.error ?? ideas.error ?? responses.error;
  if (failed) throw failed;
  if (!group.data) throw new Error('not_a_member');

  return {
    groupName: group.data.name,
    plans,
    ideas: ideas.data ?? [],
    responses: responses.data ?? [],
  };
}
