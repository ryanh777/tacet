import { afterAll, beforeAll, describe, expect, test } from 'vitest';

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

let ana: TestUser, ben: TestUser, outsider: TestUser;
let groupId: string;

beforeAll(async () => {
  [ana, ben, outsider] = await Promise.all([
    createUser('Ana'),
    createUser('Ben'),
    createUser('Olu'),
  ]);
  groupId = await ok(ana.client.rpc('create_group', { p_name: 'Climbers' }));
  await ok(ben.client.rpc('join_group', { p_code: (await getInvite(ana, groupId)).code }));
});
afterAll(() => removeUsers([ana, ben, outsider]));

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const post = (user: TestUser, overrides: Record<string, unknown> = {}) =>
  user.client.rpc('post_idea', {
    p_group_id: groupId,
    p_title: 'Bouldering',
    p_slots: [inHours(24)],
    ...overrides,
  });
const read = (user: TestUser, id: string) =>
  ok(user.client.from('ideas').select('*, time_slots(*)').eq('id', id));
const answers = (user: TestUser) =>
  ok(user.client.rpc('my_responses', { p_group_id: groupId }));

describe('posting', () => {
  test('members see the idea with its slots; the minimum defaults to 3', async () => {
    const slots = [inHours(48), inHours(24)];
    const id = await ok(
      post(ana, { p_title: '  Bouldering ', p_place: 'The Wall', p_details: 'Fun', p_slots: slots })
    );
    const [idea] = await read(ben, id);
    expect(idea).toMatchObject({
      title: 'Bouldering',
      place: 'The Wall',
      details: 'Fun',
      min_people: 3,
    });
    expect(
      idea.time_slots.map((s: { starts_at: string }) => Date.parse(s.starts_at)).sort()
    ).toEqual(slots.map((s) => Date.parse(s)).sort());
    expect(Date.parse(idea.expires_at)).toBe(Date.parse(slots[0]));
  });

  test('refuses fewer than 3 people, bad slots, blank titles and non-members', async () => {
    expect(await errorOf(post(ana, { p_min_people: 2 }))).toMatch(/min_people/);
    expect(await errorOf(post(ana, { p_min_people: null }))).toMatch(/min_people/);
    expect(await errorOf(post(ana, { p_title: '  ' }))).toMatch(/title/);
    expect(await errorOf(post(ana, { p_slots: [] }))).toBe('slot_count');
    const eleven = Array.from({ length: 11 }, (_, i) => inHours(i + 1));
    expect(await errorOf(post(ana, { p_slots: eleven }))).toBe('slot_count');
    expect(await errorOf(post(ana, { p_slots: [inHours(24), inHours(-1)] }))).toBe('slot_time');
    expect(await errorOf(post(outsider))).toBe('not_a_member');
  });
});

describe('the author stays secret', () => {
  test('nothing a member can read names the author or when it was posted', async () => {
    const id = await ok(post(ana));
    const [idea] = await read(ben, id);
    expect(Object.keys(idea).sort()).toEqual(
      'details expires_at group_id id min_people place time_slots title'.split(' ')
    );
    expect(Object.keys(idea.time_slots[0]).sort()).toEqual(['id', 'idea_id', 'starts_at']);
    expect(JSON.stringify(idea)).not.toContain(ana.id);
    expect(await answers(ben)).not.toContainEqual(expect.objectContaining({ idea_id: id }));
    expect(await answers(ana)).toContainEqual(
      expect.objectContaining({ idea_id: id, is_mine: true })
    );
  });

  test('the authors table can’t be reached, even by the author', async () => {
    for (const user of [ana, ben]) {
      expect(await errorOf(user.client.from('idea_authors').select())).toMatch(/find the table/);
      expect(await errorOf(user.client.schema('private').from('idea_authors').select())).toMatch(
        /Invalid schema/
      );
    }
    const [access] = await sql(
      `select has_table_privilege('authenticated', 'private.idea_authors', 'select') as signed_in,
              has_table_privilege('anon', 'private.idea_authors', 'select') as signed_out`
    );
    expect(access).toEqual({ signed_in: false, signed_out: false });
  });

  test('withdrawing someone else’s idea fails exactly like a made-up one', async () => {
    const id = await ok(post(ana));
    const withdraw = (ideaId: string) => ben.client.rpc('withdraw_idea', { p_idea_id: ideaId });
    const real = await withdraw(id);
    const invented = await withdraw(crypto.randomUUID());
    expect(real.error?.message).toBe('not_your_idea');
    expect(real.error).toEqual(invented.error);
    expect(await read(ben, id)).toHaveLength(1);
  });

  test('when the author leaves, the idea stays and the link to them is erased', async () => {
    const id = await ok(post(ben));
    await ben.client.rpc('leave_group', { p_group_id: groupId });
    expect(await read(ana, id)).toHaveLength(1);
    expect(await sql('select * from private.idea_authors where idea_id = $1', [id])).toEqual([]);
    await ok(ben.client.rpc('join_group', { p_code: (await getInvite(ana, groupId)).code }));
  });
});

test('outsiders and signed-out people see nothing', async () => {
  const id = await ok(post(ana));
  expect(await read(outsider, id)).toEqual([]);
  expect(await ok(outsider.client.from('time_slots').select())).toEqual([]);
  expect(await answers(outsider)).toEqual([]);
  const anon = appClient();
  expect(await errorOf(anon.from('ideas').select())).toMatch(/permission denied/);
  expect(await errorOf(anon.from('time_slots').select())).toMatch(/permission denied/);
  expect(await errorOf(anon.rpc('withdraw_idea', { p_idea_id: id }))).toMatch(/permission denied/);
  expect(await errorOf(anon.rpc('my_responses', { p_group_id: groupId }))).toMatch(
    /permission denied/
  );
});

test('ideas can’t be written to directly', async () => {
  const id = await ok(post(ana));
  const attempts = [
    ana.client.from('ideas').update({ min_people: 3 }).eq('id', id),
    ana.client.from('ideas').delete().eq('id', id),
    ben.client.from('time_slots').insert({ idea_id: id, starts_at: inHours(5) }),
  ];
  for (const error of await Promise.all(attempts.map(errorOf))) {
    expect(error).toMatch(/permission denied/);
  }
});

test('the author can withdraw an idea', async () => {
  const id = await ok(post(ana));
  expect(await errorOf(ana.client.rpc('withdraw_idea', { p_idea_id: id }))).toBeNull();
  expect(await read(ben, id)).toEqual([]);
});

test('an idea disappears for everyone after its last slot', async () => {
  const id = await ok(post(ana));
  await sql(`update ideas set expires_at = now() - interval '1 second' where id = $1`, [id]);
  for (const user of [ana, ben]) {
    expect(await read(user, id)).toEqual([]);
    expect(await ok(user.client.from('time_slots').select().eq('idea_id', id))).toEqual([]);
  }
  expect(await answers(ana)).not.toContainEqual(expect.objectContaining({ idea_id: id }));
});
