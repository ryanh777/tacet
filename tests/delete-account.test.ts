import { afterAll, beforeAll, expect, test } from 'vitest';

import {
  appClient,
  createUser,
  errorOf,
  getInvite,
  ok,
  removeUsers,
  sql,
  type TestUser,
} from './helpers';

let people: TestUser[];
let groupId: string;
let ownGroupId: string;

beforeAll(async () => {
  people = await Promise.all(['Ana', 'Ben', 'Cat', 'Dev'].map(createUser));
  groupId = await ok(people[0].client.rpc('create_group', { p_name: 'Climbers' }));
  const { code } = await getInvite(people[0], groupId);
  for (const user of people.slice(1)) await ok(user.client.rpc('join_group', { p_code: code }));
  ownGroupId = await ok(people[0].client.rpc('create_group', { p_name: 'Just me' }));
});

afterAll(() => removeUsers(people));

async function postIdea(title: string) {
  const id: string = await ok(
    people[0].client.rpc('post_idea', {
      p_group_id: groupId,
      p_title: title,
      p_slots: [new Date(Date.now() + 86_400_000).toISOString()],
    })
  );
  const [slot] = await sql('select id from time_slots where idea_id = $1', [id]);
  return { id, slot: slot.id as string };
}

test('only signed-in people can call it', async () => {
  expect(await errorOf(appClient().rpc('delete_account'))).toMatch(/permission denied/);
});

test('removes everything about the person and nothing that would expose them', async () => {
  const [ana, ben, cat, dev] = people;
  const open = await postIdea('Bouldering');
  const planned = await postIdea('Film night');
  for (const user of [ben, cat]) {
    await ok(user.client.rpc('respond', { p_idea_id: planned.id, p_slot_ids: [planned.slot] }));
  }
  await ok(dev.client.rpc('join_plan', { p_idea_id: planned.id }));
  await ok(ana.client.rpc('register_push_token', { p_token: `ExponentPushToken[${ana.id}]` }));
  await ok(
    ana.client.rpc('save_settings', {
      p_interests: ['climbing'],
      p_notify_ideas: true,
      p_notify_plans: true,
      p_notify_changes: true,
    })
  );

  await ok(ana.client.rpc('delete_account'));

  // Look for the id in every column that can hold a person, so new tables are covered too.
  const columns = await sql(
    `select n.nspname as schema, c.relname as table, a.attname as column
     from pg_constraint k
     join pg_class c on c.oid = k.conrelid
     join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attnum = any (k.conkey)
     where k.contype = 'f' and n.nspname in ('public', 'private')
       and k.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`
  );
  expect(columns.length).toBeGreaterThan(5);
  for (const { schema, table, column } of columns) {
    const rows = await sql(`select 1 from ${schema}.${table} where ${column} = $1`, [ana.id]);
    expect(rows, `${schema}.${table}.${column}`).toEqual([]);
  }
  expect(await sql('select 1 from auth.users where id = $1', [ana.id])).toEqual([]);

  // Their open idea is still there for everyone else.
  const ideas = await ok(ben.client.from('ideas').select('id').eq('id', open.id));
  expect(ideas).toHaveLength(1);

  // The plan carries on without them, someone else owns the group, and theirs alone is gone.
  const going = await ok(ben.client.from('attendees').select('user_id').eq('idea_id', planned.id));
  expect(going.map((row) => row.user_id).sort()).toEqual([ben.id, cat.id, dev.id].sort());
  const [group] = await sql('select owner_id from public.groups where id = $1', [groupId]);
  expect(people.slice(1).map((user) => user.id)).toContain(group.owner_id);
  expect(await sql('select 1 from public.groups where id = $1', [ownGroupId])).toEqual([]);
});

test('an app still signed in to a deleted account can do nothing', async () => {
  const [ana] = people;
  expect(await errorOf(ana.client.rpc('create_group', { p_name: 'Back' }))).not.toBeNull();
  expect(await ok(ana.client.from('groups').select('id'))).toEqual([]);

  // What the app does next: signing out has to work although the account is gone.
  expect(await errorOf(ana.client.auth.signOut({ scope: 'local' }))).toBeNull();
  expect((await ana.client.auth.getSession()).data.session).toBeNull();
});

test('expired ideas are forgotten, with who posted and answered; plans are kept', async () => {
  const [ben, cat] = people.slice(1);
  const post = async (title: string) => {
    const id: string = await ok(
      ben.client.rpc('post_idea', {
        p_group_id: groupId,
        p_title: title,
        p_slots: [new Date(Date.now() + 86_400_000).toISOString()],
      })
    );
    const [slot] = await sql('select id from time_slots where idea_id = $1', [id]);
    await ok(cat.client.rpc('respond', { p_idea_id: id, p_slot_ids: [slot.id] }));
    return { id, slot: slot.id as string };
  };
  const [old, recent, planned] = [await post('Old'), await post('Recent'), await post('Planned')];
  await ok(
    people[3].client.rpc('respond', { p_idea_id: planned.id, p_slot_ids: [planned.slot] })
  );
  await sql(`update public.ideas set expires_at = now() - interval '2 days' where id = any($1)`, [
    [old.id, planned.id],
  ]);

  await sql('select private.forget_expired_ideas()');

  const left = await sql('select id from public.ideas where id = any($1)', [
    [old.id, recent.id, planned.id],
  ]);
  expect(left.map((row) => row.id).sort()).toEqual([recent.id, planned.id].sort());
  for (const table of ['idea_authors', 'responses']) {
    expect(await sql(`select 1 from private.${table} where idea_id = $1`, [old.id])).toEqual([]);
  }
});
