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

const NAMES = ['Ana', 'Ben', 'Cat', 'Dev', 'Eve', 'Fay'];
let people: TestUser[];
let outsider: TestUser;
let groupId: string;

beforeAll(async () => {
  [outsider, ...people] = await Promise.all(['Olu', ...NAMES].map(createUser));
  groupId = await ok(people[0].client.rpc('create_group', { p_name: 'Climbers' }));
  const { code } = await getInvite(people[0], groupId);
  for (const user of people.slice(1)) await ok(user.client.rpc('join_group', { p_code: code }));
});
afterAll(() => removeUsers([outsider, ...people]));

type Action = 'join_plan' | 'back_out' | 'still_in';
const act = (user: TestUser, action: Action, id: string) =>
  errorOf(user.client.rpc(action, { p_idea_id: id }));

/** Makes a real plan with the first `count` people going, through the same steps as the app. */
async function newPlan(count: number) {
  const id: string = await ok(
    people[0].client.rpc('post_idea', {
      p_group_id: groupId,
      p_title: 'Bouldering',
      p_slots: [new Date(Date.now() + 86_400_000).toISOString()],
    })
  );
  const [slot] = await sql('select id from time_slots where idea_id = $1', [id]);
  for (const user of people.slice(1, 3)) {
    await ok(user.client.rpc('respond', { p_idea_id: id, p_slot_ids: [slot.id] }));
  }
  for (const user of people.slice(3, count)) expect(await act(user, 'join_plan', id)).toBeNull();
  return id;
}

/** The plan as a member's app reads it. */
async function read(id: string, reader = people[5]) {
  const plan = (await ok(
    reader.client
      .from('plans')
      .select('called_off, attendees(asked, profiles(name))')
      .eq('idea_id', id)
      .single()
  )) as unknown as {
    called_off: boolean;
    attendees: { asked: boolean; profiles: { name: string } }[];
  };
  const names = (rows: typeof plan.attendees) => rows.map((a) => a.profiles.name).sort();
  return {
    calledOff: plan.called_off,
    going: names(plan.attendees),
    asked: names(plan.attendees.filter((a) => a.asked)),
  };
}

describe('joining and backing out', () => {
  test('a member can join, back out and join again; repeats are harmless', async () => {
    const id = await newPlan(3);
    const [, , , dev] = people;
    for (const action of ['join_plan', 'join_plan'] as const) {
      expect(await act(dev, action, id)).toBeNull();
      expect((await read(id)).going).toEqual(['Ana', 'Ben', 'Cat', 'Dev']);
    }
    for (const action of ['back_out', 'back_out'] as const) {
      expect(await act(dev, action, id)).toBeNull();
      expect(await read(id)).toEqual({
        calledOff: false,
        going: ['Ana', 'Ben', 'Cat'],
        asked: [],
      });
    }
    await act(dev, 'join_plan', id);
    expect((await read(id)).going).toHaveLength(4);
  });

  test('someone who isn’t going can’t trigger the question', async () => {
    const id = await newPlan(3);
    await act(people[3], 'back_out', id);
    await act(people[4], 'back_out', id);
    expect(await read(id)).toEqual({ calledOff: false, going: ['Ana', 'Ben', 'Cat'], asked: [] });
  });

  test('outsiders, signed-out people and made-up plans are refused', async () => {
    const id = await newPlan(3);
    for (const action of ['join_plan', 'back_out', 'still_in'] as const) {
      expect(await act(outsider, action, id)).toBe('plan_closed');
      expect(await act(people[0], action, crypto.randomUUID())).toBe('plan_closed');
      expect(await errorOf(appClient().rpc(action, { p_idea_id: id }))).toMatch(
        /permission denied/
      );
    }
    expect((await read(id)).going).toHaveLength(3);
  });

  test('nothing can change once the plan has started', async () => {
    const id = await newPlan(3);
    await sql(`update plans set starts_at = now() - interval '1 minute' where idea_id = $1`, [id]);
    expect(await act(people[3], 'join_plan', id)).toBe('plan_closed');
    expect(await act(people[0], 'back_out', id)).toBe('plan_closed');
  });
});

describe('asking whether it’s still on', () => {
  // [people going, drop-outs, whether the rest should be asked]
  test.each([
    [3, 1, false], // exactly a third
    [4, 1, false],
    [4, 2, true],
    [5, 1, false],
    [5, 2, true],
    [6, 2, false], // exactly a third
    [6, 3, true],
  ])('%i going, %i drop out: asked = %s', async (going, dropOuts, asked) => {
    const id = await newPlan(going);
    for (const user of people.slice(0, dropOuts)) await act(user, 'back_out', id);
    const left = NAMES.slice(dropOuts, going);
    expect(await read(id)).toEqual({ calledOff: false, going: left, asked: asked ? left : [] });
  });

  test('each person answers for themselves', async () => {
    const id = await newPlan(5);
    await act(people[0], 'back_out', id);
    await act(people[1], 'back_out', id);
    await act(people[2], 'still_in', id);
    expect(await read(id)).toEqual({
      calledOff: false,
      going: ['Cat', 'Dev', 'Eve'],
      asked: ['Dev', 'Eve'],
    });
    // Someone joining now has obviously just said yes.
    await act(people[5], 'join_plan', id);
    expect((await read(id)).asked).toEqual(['Dev', 'Eve']);
  });

  test('after asking, a further drop is measured from the people who were left', async () => {
    const id = await newPlan(6);
    for (const user of people.slice(0, 3)) await act(user, 'back_out', id);
    for (const user of people.slice(3)) await act(user, 'still_in', id);
    // Three left, one more goes: exactly a third, so nobody is asked again.
    await act(people[3], 'back_out', id);
    expect(await read(id)).toEqual({ calledOff: false, going: ['Eve', 'Fay'], asked: [] });
  });

  test('new people joining make up for drop-outs', async () => {
    const id = await newPlan(4);
    await act(people[0], 'back_out', id);
    await act(people[4], 'join_plan', id);
    await act(people[1], 'back_out', id);
    // Two have dropped out, but three of the original four places are filled.
    expect((await read(id)).asked).toEqual([]);
  });

  test('with fewer than two left the plan is called off for good', async () => {
    const id = await newPlan(3);
    await act(people[0], 'back_out', id);
    expect((await read(id)).calledOff).toBe(false);
    await act(people[1], 'back_out', id);
    expect(await read(id)).toEqual({ calledOff: true, going: ['Cat'], asked: [] });
    expect(await act(people[4], 'join_plan', id)).toBe('plan_closed');
  });

  test('leaving the group counts as dropping out', async () => {
    const id = await newPlan(4);
    const { code } = await getInvite(people[0], groupId);
    for (const user of people.slice(2, 4)) {
      expect(await errorOf(user.client.rpc('leave_group', { p_group_id: groupId }))).toBeNull();
    }
    expect(await read(id)).toEqual({
      calledOff: false,
      going: ['Ana', 'Ben'],
      asked: ['Ana', 'Ben'],
    });
    for (const user of people.slice(2, 4)) {
      await ok(user.client.rpc('join_group', { p_code: code }));
    }
    expect((await read(id)).going).toEqual(['Ana', 'Ben']);
  });

  test('people dropping out at the same moment are all counted', async () => {
    for (let round = 0; round < 8; round++) {
      const id = await newPlan(6);
      const errors = await Promise.all(people.slice(0, 3).map((p) => act(p, 'back_out', id)));
      expect(errors).toEqual([null, null, null]);
      const left = ['Dev', 'Eve', 'Fay'];
      expect(await read(id)).toEqual({ calledOff: false, going: left, asked: left });
    }
  });

  test('two people who back out together call the plan off, not leave it with none', async () => {
    for (let round = 0; round < 8; round++) {
      const id = await newPlan(3);
      await act(people[0], 'back_out', id);
      const errors = await Promise.all(people.slice(1, 3).map((p) => act(p, 'back_out', id)));
      // The second is told the plan has already been called off.
      expect(errors.filter((e) => e === null)).toHaveLength(1);
      expect(errors.filter((e) => e !== null)).toEqual(['plan_closed']);
      expect((await read(id)).calledOff).toBe(true);
    }
  });
});
