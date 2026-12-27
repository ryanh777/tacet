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

let ana: TestUser, ben: TestUser, cat: TestUser, dev: TestUser, eve: TestUser;
let outsider: TestUser;
let groupId: string;

beforeAll(async () => {
  [ana, ben, cat, dev, eve, outsider] = await Promise.all(
    ['Ana', 'Ben', 'Cat', 'Dev', 'Eve', 'Olu'].map(createUser)
  );
  groupId = await ok(ana.client.rpc('create_group', { p_name: 'Climbers' }));
  const { code } = await getInvite(ana, groupId);
  for (const user of [ben, cat, dev, eve]) {
    await ok(user.client.rpc('join_group', { p_code: code }));
  }
});
afterAll(() => removeUsers([ana, ben, cat, dev, eve, outsider]));

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

/** Posts an idea as Ana. Its slots come back in date order. */
async function newIdea({ hours = [24, 48], min = 3 } = {}) {
  const id: string = await ok(
    ana.client.rpc('post_idea', {
      p_group_id: groupId,
      p_title: 'Bouldering',
      p_slots: hours.map(inHours),
      p_min_people: min,
    })
  );
  const rows = await sql('select id from time_slots where idea_id = $1 order by starts_at', [id]);
  return { id, slots: rows.map((row) => row.id as string) };
}

const respond = (user: TestUser, ideaId: string, slots: string[]) =>
  errorOf(user.client.rpc('respond', { p_idea_id: ideaId, p_slot_ids: slots }));

/** The plan as a member's app would read it, with names sorted. */
async function planOf(ideaId: string, reader = eve) {
  const rows = (await ok(
    reader.client
      .from('plans')
      .select('starts_at, attendees(profiles(name))')
      .eq('idea_id', ideaId)
  )) as unknown as { starts_at: string; attendees: { profiles: { name: string } }[] }[];
  expect(rows.length).toBeLessThanOrEqual(1);
  if (!rows[0]) return null;
  return {
    startsAt: Date.parse(rows[0].starts_at),
    names: rows[0].attendees.map((a) => a.profiles.name).sort(),
  };
}

const startOf = async (slotId: string) =>
  (await sql('select starts_at from time_slots where id = $1', [slotId]))[0].starts_at.getTime();

describe('reaching the minimum', () => {
  test('a plan appears exactly when one slot gets enough people, not before', async () => {
    const { id, slots } = await newIdea();
    expect(await respond(ben, id, [slots[0]])).toBeNull();
    expect(await planOf(id)).toBeNull();
    // Three people are now in, but no single slot has three.
    expect(await respond(cat, id, [slots[1]])).toBeNull();
    expect(await planOf(id)).toBeNull();
    expect(await respond(dev, id, [slots[1]])).toBeNull();
    expect(await planOf(id)).toEqual({
      startsAt: await startOf(slots[1]),
      names: ['Ana', 'Cat', 'Dev'],
    });
  });

  test('a higher minimum is respected', async () => {
    const { id, slots } = await newIdea({ min: 4 });
    await respond(ben, id, slots);
    await respond(cat, id, slots);
    expect(await planOf(id)).toBeNull();
    await respond(dev, id, slots);
    expect((await planOf(id))?.names).toEqual(['Ana', 'Ben', 'Cat', 'Dev']);
  });

  test('when several slots get there at once, the earliest wins', async () => {
    const { id, slots } = await newIdea({ hours: [72, 24, 48] });
    await respond(ben, id, slots);
    await respond(cat, id, [slots[2], slots[1]]);
    expect((await planOf(id))?.startsAt).toBe(await startOf(slots[1]));
  });

  test('responding twice counts once, and a changed answer replaces the old one', async () => {
    const { id, slots } = await newIdea();
    await respond(ben, id, [slots[0]]);
    await respond(ben, id, [slots[0], slots[0]]);
    expect(await planOf(id)).toBeNull();
    await respond(ben, id, []);
    await respond(cat, id, [slots[0]]);
    expect(await planOf(id)).toBeNull();
    await respond(ben, id, [slots[0]]);
    expect((await planOf(id))?.names).toEqual(['Ana', 'Ben', 'Cat']);
  });

  test('a time that has passed never becomes the plan', async () => {
    const { id, slots } = await newIdea();
    await respond(ben, id, slots);
    await sql(`update time_slots set starts_at = now() - interval '1 minute' where id = $1`, [
      slots[0],
    ]);
    expect(await respond(cat, id, [slots[0]])).toBe('slot_gone');
    await respond(cat, id, [slots[1]]);
    expect((await planOf(id))?.startsAt).toBe(await startOf(slots[1]));
  });

  test('someone who has left no longer counts', async () => {
    const { id, slots } = await newIdea();
    await respond(dev, id, slots);
    await ok(ana.client.rpc('get_invite', { p_group_id: groupId }));
    expect(await errorOf(dev.client.rpc('leave_group', { p_group_id: groupId }))).toBeNull();
    await respond(ben, id, slots);
    expect(await planOf(id)).toBeNull();
    const { code } = await getInvite(ana, groupId);
    await ok(dev.client.rpc('join_group', { p_code: code }));
    await respond(cat, id, slots);
    expect((await planOf(id))?.names).toEqual(['Ana', 'Ben', 'Cat']);
  });
});

describe('at the same moment', () => {
  test('simultaneous taps make exactly one plan', async () => {
    for (let round = 0; round < 15; round++) {
      const { id, slots } = await newIdea();
      // Ben and Cat complete the first slot while Dev and Eve complete the second.
      const taps: [TestUser, string][] = [
        [ben, slots[0]],
        [dev, slots[1]],
        [cat, slots[0]],
        [eve, slots[1]],
      ];
      const errors = await Promise.all(taps.map(([user, slot]) => respond(user, id, [slot])));
      const plan = await planOf(id);
      // Ana counts already, so two taps can be enough. Anyone later is told the
      // idea has closed, and must not be on the plan.
      errors.forEach((error, i) => {
        if (error === null) return;
        expect(error).toBe('idea_closed');
        expect(plan?.names).not.toContain(taps[i][0].name);
      });
      expect(errors.filter((error) => error === null).length).toBeGreaterThanOrEqual(2);
      expect([
        ['Ana', 'Ben', 'Cat'],
        ['Ana', 'Dev', 'Eve'],
      ]).toContainEqual(plan?.names);
    }
  });

  test('withdrawing during the deciding tap leaves a plan or nothing, never half', async () => {
    for (let round = 0; round < 10; round++) {
      const { id, slots } = await newIdea();
      await respond(ben, id, slots);
      const [answer, withdrawal] = await Promise.all([
        respond(cat, id, slots),
        errorOf(ana.client.rpc('withdraw_idea', { p_idea_id: id })),
      ]);
      const plan = await planOf(id);
      if (withdrawal === null) {
        expect(answer).toBe('idea_closed');
        expect(plan).toBeNull();
      } else {
        expect(withdrawal).toBe('not_your_idea');
        expect(answer).toBeNull();
        expect(plan?.names).toEqual(['Ana', 'Ben', 'Cat']);
      }
    }
  });

  test('leaving during other people’s taps never deadlocks', async () => {
    for (let round = 0; round < 5; round++) {
      const { id, slots } = await newIdea({ min: 5 });
      await respond(eve, id, slots);
      const { code } = await getInvite(ana, groupId);
      const errors = await Promise.all([
        respond(ben, id, slots),
        errorOf(eve.client.rpc('leave_group', { p_group_id: groupId })),
        respond(cat, id, slots),
      ]);
      expect(errors).toEqual([null, null, null]);
      await ok(eve.client.rpc('join_group', { p_code: code }));
    }
  });
});

describe('responses stay secret', () => {
  test('nobody, not even the poster, can read who responded or any count', async () => {
    const { id, slots } = await newIdea();
    const before = await ok(ana.client.from('ideas').select('*, time_slots(*)').eq('id', id));
    await respond(ben, id, [slots[0]]);
    await respond(cat, id, []);

    for (const user of [ana, dev]) {
      const after = await ok(user.client.from('ideas').select('*, time_slots(*)').eq('id', id));
      expect(after).toEqual(before);
      for (const table of ['responses', 'response_slots']) {
        expect(await errorOf(user.client.from(table).select())).toMatch(/find the table/);
        expect(await errorOf(user.client.schema('private').from(table).select())).toMatch(
          /Invalid schema/
        );
      }
    }
    // Each person gets only their own answer back.
    const mine = async (user: TestUser) =>
      (
        (await ok(user.client.rpc('my_responses', { p_group_id: groupId }))) as { idea_id: string }[]
      ).filter((row) => row.idea_id === id);
    expect(await mine(ben)).toEqual([{ idea_id: id, is_mine: false, slot_ids: [slots[0]] }]);
    expect(await mine(cat)).toEqual([{ idea_id: id, is_mine: false, slot_ids: [] }]);
    expect(await mine(dev)).toEqual([]);

    const [access] = await sql(
      `select has_table_privilege('authenticated', 'private.responses', 'select') as a,
              has_table_privilege('authenticated', 'private.response_slots', 'select') as b`
    );
    expect(access).toEqual({ a: false, b: false });
  });

  test('“Not for me” leaves the idea in place for everyone else', async () => {
    const { id } = await newIdea();
    await respond(ben, id, []);
    expect(await ok(cat.client.from('ideas').select('id').eq('id', id))).toHaveLength(1);
  });

  test('once there is a plan, responses and the author are erased', async () => {
    const { id, slots } = await newIdea();
    await respond(dev, id, [slots[1]]);
    await respond(ben, id, [slots[0]]);
    await respond(cat, id, [slots[0]]);
    // Dev picked the other time, so isn't on the plan, and nothing says they answered.
    expect((await planOf(id))?.names).toEqual(['Ana', 'Ben', 'Cat']);
    for (const table of ['responses', 'response_slots', 'idea_authors']) {
      expect(await sql(`select * from private.${table} where idea_id = $1`, [id])).toEqual([]);
    }
    expect(await errorOf(ana.client.rpc('withdraw_idea', { p_idea_id: id }))).toBe(
      'not_your_idea'
    );
    expect(await respond(eve, id, slots)).toBe('idea_closed');
  });
});

describe('who can do what', () => {
  test('outsiders can’t respond, and learn nothing from trying', async () => {
    const { id, slots } = await newIdea();
    expect(await respond(outsider, id, slots)).toBe('idea_closed');
    expect(await respond(outsider, crypto.randomUUID(), [])).toBe('idea_closed');
  });

  test('outsiders and signed-out people can’t see plans or who’s going', async () => {
    const { id, slots } = await newIdea();
    await respond(ben, id, slots);
    await respond(cat, id, slots);
    expect(await planOf(id)).not.toBeNull();
    expect(await ok(outsider.client.from('plans').select())).toEqual([]);
    expect(await ok(outsider.client.from('attendees').select())).toEqual([]);
    const anon = appClient();
    expect(await errorOf(anon.from('plans').select())).toMatch(/permission denied/);
    expect(await errorOf(anon.from('attendees').select())).toMatch(/permission denied/);
    expect(await errorOf(anon.rpc('respond', { p_idea_id: id, p_slot_ids: [] }))).toMatch(
      /permission denied/
    );
  });

  test('plans and attendees can’t be written directly', async () => {
    const { id, slots } = await newIdea();
    const row = { idea_id: id, group_id: groupId, starts_at: inHours(1) };
    expect(await errorOf(ben.client.from('plans').insert(row))).toMatch(/permission denied/);
    await respond(ben, id, slots);
    await respond(cat, id, slots);
    const attempt = eve.client.from('attendees').insert({ idea_id: id, user_id: eve.id });
    expect(await errorOf(attempt)).toMatch(/permission denied/);
    const removal = eve.client.from('attendees').delete().eq('user_id', ana.id);
    expect(await errorOf(removal)).toMatch(/permission denied/);
  });

  test('slots must belong to the idea, and the poster can’t answer their own', async () => {
    const first = await newIdea();
    const second = await newIdea();
    expect(await respond(ben, first.id, [second.slots[0]])).toBe('slot_gone');
    expect(await respond(ben, first.id, [null as unknown as string])).toBe('slot_gone');
    expect(await respond(ana, first.id, [])).toBe('poster_is_going');
  });

  test('a plan is still visible after the idea’s last slot has started', async () => {
    const { id, slots } = await newIdea();
    await respond(ben, id, slots);
    await respond(cat, id, slots);
    await sql(`update ideas set expires_at = now() - interval '1 second' where id = $1`, [id]);
    expect(await ok(dev.client.from('ideas').select('title').eq('id', id))).toHaveLength(1);
  });
});
