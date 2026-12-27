import { afterAll, beforeAll, expect, test } from 'vitest';

import { inviteLink, parseInvite } from '@/lib/invite-code';
import { createUser, errorOf, getInvite, ok, removeUsers, sql, type TestUser } from './helpers';

let ana: TestUser, ben: TestUser, cat: TestUser, nameless: TestUser;

beforeAll(async () => {
  [ana, ben, cat, nameless] = await Promise.all([
    createUser('Ana'),
    createUser('Ben'),
    createUser('Cat'),
    createUser(null),
  ]);
});
afterAll(() => removeUsers([ana, ben, cat, nameless]));

const newGroup = async (): Promise<string> =>
  ok(ana.client.rpc('create_group', { p_name: 'Climbers' }));
const join = (user: TestUser, code: string) => user.client.rpc('join_group', { p_code: code });
const memberIds = async (id: string) =>
  (await sql('select user_id from memberships where group_id = $1 order by joined_at', [id])).map(
    (row) => row.user_id
  );

test('one link works for several people, and joining twice is harmless', async () => {
  const id = await newGroup();
  const { code, expires_at } = await getInvite(ana, id);
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
  const days = (Date.parse(expires_at) - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(6.9);
  expect(days).toBeLessThan(7.1);

  expect(await ok(join(ben, code))).toBe(id);
  expect(await ok(join(ben, code))).toBe(id);
  expect(await ok(join(cat, code.toLowerCase()))).toBe(id);
  expect(await memberIds(id)).toEqual([ana.id, ben.id, cat.id]);
  expect((await getInvite(ben, id)).code).toBe(code);
});

test('a valid invite shows the group’s name before joining', async () => {
  const { code } = await getInvite(ana, await newGroup());
  const preview = await ok(ben.client.rpc('preview_invite', { p_code: code }).single());
  expect(preview).toMatchObject({ group_name: 'Climbers', already_member: false });
});

test('invented and empty invites fail', async () => {
  for (const code of ['AAAAAAAAAAAA', '', '%']) {
    expect(await errorOf(join(ben, code))).toBe('invite_invalid');
    expect(await errorOf(ben.client.rpc('preview_invite', { p_code: code }))).toBe(
      'invite_invalid'
    );
  }
});

test('an expired invite fails, and sharing again makes a new one', async () => {
  const id = await newGroup();
  const { code } = await getInvite(ana, id);
  await sql(`update invites set expires_at = now() - interval '1 second' where group_id = $1`, [
    id,
  ]);
  expect(await errorOf(join(ben, code))).toBe('invite_invalid');
  expect(await errorOf(ben.client.rpc('preview_invite', { p_code: code }))).toBe('invite_invalid');

  const fresh = await getInvite(ana, id);
  expect(fresh.code).not.toBe(code);
  expect(await ok(join(ben, fresh.code))).toBe(id);
});

test('only the owner can reset the invite, and the old one stops working', async () => {
  const id = await newGroup();
  const { code } = await getInvite(ana, id);
  await ok(join(ben, code));
  expect(await errorOf(ben.client.rpc('reset_invite', { p_group_id: id }))).toBe('not_the_owner');

  await ok(ana.client.rpc('reset_invite', { p_group_id: id }));
  expect(await errorOf(join(cat, code))).toBe('invite_invalid');
  await ok(join(cat, (await getInvite(ana, id)).code));
});

test('leaving hides the group, passes on ownership and finally deletes the group', async () => {
  const id = await newGroup();
  await ok(join(ben, (await getInvite(ana, id)).code));

  expect(await errorOf(ana.client.rpc('leave_group', { p_group_id: id }))).toBeNull();
  expect(await ok(ana.client.from('groups').select().eq('id', id))).toEqual([]);
  expect(await sql('select owner_id from groups where id = $1', [id])).toEqual([
    { owner_id: ben.id },
  ]);

  expect(await errorOf(ben.client.rpc('leave_group', { p_group_id: id }))).toBeNull();
  expect(await sql('select id from groups where id = $1', [id])).toEqual([]);
});

test('when the last two leave at the same moment, no empty group is left', async () => {
  for (let i = 0; i < 10; i++) {
    const id = await newGroup();
    await ok(join(ben, (await getInvite(ana, id)).code));
    const errors = await Promise.all(
      [ana, ben].map((user) => errorOf(user.client.rpc('leave_group', { p_group_id: id })))
    );
    expect(errors).toEqual([null, null]);
    expect(await sql('select id from groups where id = $1', [id])).toEqual([]);
  }
});

test('names are required, and blank ones are refused', async () => {
  const { code } = await getInvite(ana, await newGroup());
  expect(await errorOf(join(nameless, code))).toMatch(/foreign key/);
  expect(await errorOf(nameless.client.rpc('set_name', { p_name: '   ' }))).toMatch(/check/);
  expect(await errorOf(ana.client.rpc('create_group', { p_name: ' ' }))).toMatch(/check/);
});

test('the app understands a link or a code, however it’s typed', () => {
  for (const text of [
    inviteLink('ABCD2345WXYZ'),
    'tacet://join/ABCD2345WXYZ',
    ' abcd2345wxyz ',
    'ABCD 2345 WXYZ',
    'https://example.com/join/ABCD2345WXYZ?from=chat',
  ]) {
    expect(parseInvite(text)).toBe('ABCD2345WXYZ');
  }
  expect(parseInvite('  ')).toBe('');
});
