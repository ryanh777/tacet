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
  const { code } = await getInvite(ana, groupId);
  await ok(ben.client.rpc('join_group', { p_code: code }));
});
afterAll(() => removeUsers([ana, ben, outsider]));

describe('members', () => {
  test('see the group, each other and each other’s names', async () => {
    const groups = await ok(ben.client.from('groups').select('name'));
    expect(groups).toEqual([{ name: 'Climbers' }]);
    const members = await ok(ben.client.from('memberships').select('profiles(name)'));
    expect(JSON.stringify(members)).toContain('Ana');
    expect(members).toHaveLength(2);
  });

  test('can’t read invites directly', async () => {
    expect(await errorOf(ana.client.from('invites').select())).toMatch(/permission denied/);
  });
});

describe('someone outside the group', () => {
  test('sees no groups, memberships or names but their own', async () => {
    expect(await ok(outsider.client.from('groups').select())).toEqual([]);
    expect(await ok(outsider.client.from('memberships').select())).toEqual([]);
    expect(await ok(outsider.client.from('profiles').select('name'))).toEqual([{ name: 'Olu' }]);
  });

  test('can’t get or reset the invite, or leave', async () => {
    const args = { p_group_id: groupId };
    expect(await errorOf(outsider.client.rpc('get_invite', args))).toBe('not_a_member');
    expect(await errorOf(outsider.client.rpc('reset_invite', args))).toBe('not_the_owner');
    expect(await errorOf(outsider.client.rpc('leave_group', args))).toBe('not_a_member');
  });
});

describe('writing to tables directly', () => {
  test('is refused for everyone, including owners', async () => {
    const attempts = [
      outsider.client.from('memberships').insert({ group_id: groupId, user_id: outsider.id }),
      ana.client.from('memberships').delete().eq('user_id', ben.id),
      ana.client.from('groups').update({ name: 'Changed' }).eq('id', groupId),
      ben.client.from('groups').update({ owner_id: ben.id }).eq('id', groupId),
      ben.client.from('profiles').update({ name: 'Not Ana' }).eq('id', ana.id),
      outsider.client.from('invites').insert({ group_id: groupId, code: 'X', expires_at: 'now' }),
    ];
    for (const error of await Promise.all(attempts.map(errorOf))) {
      expect(error).toMatch(/permission denied/);
    }
    expect(await sql('select name, owner_id from groups where id = $1', [groupId])).toEqual([
      { name: 'Climbers', owner_id: ana.id },
    ]);
  });
});

describe('signed out', () => {
  test('can read nothing and call nothing', async () => {
    const anon = appClient();
    for (const table of ['profiles', 'groups', 'memberships', 'invites']) {
      expect(await errorOf(anon.from(table).select()), table).toMatch(/permission denied/);
    }
    const calls = {
      set_name: { p_name: 'x' },
      create_group: { p_name: 'x' },
      get_invite: { p_group_id: groupId },
      reset_invite: { p_group_id: groupId },
      preview_invite: { p_code: 'x' },
      join_group: { p_code: 'x' },
      leave_group: { p_group_id: groupId },
    };
    for (const [name, args] of Object.entries(calls)) {
      expect(await errorOf(anon.rpc(name, args)), name).toMatch(/permission denied/);
    }
  });
});

test('every public table has row-level security on', async () => {
  const open = await sql(
    `select relname from pg_class
     where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`
  );
  expect(open).toEqual([]);
});
