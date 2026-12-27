import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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

const everyone: TestUser[] = [];
afterAll(() => removeUsers(everyone));

/** A new group, owned by the first person. */
async function makeGroup(...names: string[]) {
  const people = await Promise.all(names.map(createUser));
  everyone.push(...people);
  const groupId: string = await ok(people[0].client.rpc('create_group', { p_name: 'Climbers' }));
  const { code } = await getInvite(people[0], groupId);
  // One at a time, so the joining order is certain.
  for (const user of people.slice(1)) await ok(user.client.rpc('join_group', { p_code: code }));
  return { groupId, people, code };
}

async function post(user: TestUser, groupId: string, title = 'Bouldering') {
  const id: string = await ok(
    user.client.rpc('post_idea', {
      p_group_id: groupId,
      p_title: title,
      p_slots: [new Date(Date.now() + 86_400_000).toISOString()],
    })
  );
  const [slot] = await sql('select id from public.time_slots where idea_id = $1', [id]);
  return { id, slot: slot.id as string };
}
const go = (user: TestUser, idea: { id: string; slot: string }) =>
  ok(user.client.rpc('respond', { p_idea_id: idea.id, p_slot_ids: [idea.slot] }));

const reportIdea = (user: TestUser, id: string, extra: Record<string, unknown> = {}) =>
  user.client.rpc('report_idea', { p_idea_id: id, p_reason: 'abuse', ...extra });
const openReport = async (ideaId: string) =>
  (await sql('select id from private.reports where idea_id = $1 and resolved_at is null', [ideaId]))[0]
    ?.id as string;
const resolve = async (reportId: string, action: string): Promise<string> =>
  (await sql('select private.resolve_report($1, $2) as said', [reportId, action]))[0].said;
const memberNames = async (user: TestUser, groupId: string) =>
  (await ok(user.client.from('memberships').select('profiles(name)').eq('group_id', groupId)))
    .map((m) => (m.profiles as unknown as { name: string }).name)
    .sort();

/** Everything the app can read as this person, from every table and every list function. */
async function everythingSeenBy(user: TestUser, groupId: string) {
  const tables = await sql(
    `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v')
     order by relname`
  );
  const seen: Record<string, unknown> = {};
  for (const { relname } of tables) {
    const { data, error } = await user.client.from(relname).select();
    const rows = (data ?? []).map((row) => JSON.stringify(row)).sort();
    seen[relname] = error ? error.message : rows;
  }
  for (const name of ['my_responses', 'removed_members']) {
    const { data, error } = await user.client.rpc(name, { p_group_id: groupId });
    seen[name] = error ? error.message : data;
  }
  return seen;
}

describe('reporting never shows who posted', () => {
  test('the reporter gets the same empty reply whoever posted, and nobody can read more', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat', 'Dev');
    const [ana, ben, cat, dev] = people;
    const before = await Promise.all(people.map((p) => everythingSeenBy(p, groupId)));

    const replies = [];
    for (const poster of [ana, ben, dev]) {
      const { id } = await post(poster, groupId);
      const { data, error, status } = await reportIdea(cat, id);
      replies.push({ data, error, status });
      await sql('delete from public.ideas where id = $1', [id]);
    }
    expect(replies).toEqual(Array(3).fill({ data: null, error: null, status: 204 }));
    expect(await Promise.all(people.map((p) => everythingSeenBy(p, groupId)))).toEqual(before);
  });

  test('others, the owner and the poster notice nothing; the reporter just loses the idea', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat');
    const [ana, ben, cat] = people;
    const { id } = await post(ben, groupId);
    const watchers = [ana, ben];
    const before = await Promise.all(watchers.map((p) => everythingSeenBy(p, groupId)));
    await ok(reportIdea(cat, id));
    expect(await Promise.all(watchers.map((p) => everythingSeenBy(p, groupId)))).toEqual(before);
    expect(await ok(cat.client.from('ideas').select('id'))).toEqual([]);
    expect(await ok(cat.client.from('time_slots').select('id'))).toEqual([]);
  });

  test('the report list has no poster, reporter, exact time or ids of people', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat');
    const [, ben, cat] = people;
    const { id } = await post(ben, groupId);
    await ok(reportIdea(cat, id, { p_note: ' Not okay ' }));
    const rows = await sql('select * from private.open_reports where id = $1', [
      await openReport(id),
    ]);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ['content', 'id', 'kind', 'note', 'reason', 'reported_on'].sort()
    );
    expect(rows[0]).toMatchObject({ kind: 'idea', content: 'Bouldering', note: 'Not okay' });
    expect(JSON.stringify(rows)).not.toMatch(new RegExp(people.map((p) => p.id).join('|')));
  });

  test('banning the poster looks to the group like the idea being withdrawn', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat', 'Dev');
    const [ana, ben, cat, dev] = people;
    const other = await post(ben, groupId, 'Film night');
    const before = await Promise.all([ana, dev].map((p) => everythingSeenBy(p, groupId)));

    const { id } = await post(ben, groupId, 'Something awful');
    await ok(reportIdea(cat, id));
    const said = await resolve(await openReport(id), 'ban');
    expect(said).toBe('Removed, and the poster is banned.');

    expect(await Promise.all([ana, dev].map((p) => everythingSeenBy(p, groupId)))).toEqual(before);
    expect(await memberNames(ana, groupId)).toEqual(['Ana', 'Ben', 'Cat', 'Dev']);
    expect(await ok(ana.client.from('ideas').select('id'))).toEqual([{ id: other.id }]);

    // The owner sees nothing change even when the owner is the one banned.
    const second = await post(ana, groupId, 'Also awful');
    await ok(reportIdea(cat, second.id));
    await resolve(await openReport(second.id), 'ban');
    expect(await memberNames(dev, groupId)).toEqual(['Ana', 'Ben', 'Cat', 'Dev']);
    expect(await ok(dev.client.from('groups').select('owner_id'))).toEqual([{ owner_id: ana.id }]);
  });

  test('the app can’t reach reports, bans or the functions that deal with them', async () => {
    const { people } = await makeGroup('Ana');
    for (const table of ['reports', 'open_reports', 'bans', 'removed_members', 'hidden_ideas']) {
      expect(await errorOf(people[0].client.schema('private').from(table).select())).toMatch(
        /Invalid schema/
      );
    }
    const open = await sql(
      `select c.relname as name from pg_class c where c.relnamespace = 'private'::regnamespace
         and c.relkind in ('r', 'v') and has_table_privilege('authenticated', c.oid, 'select')
       union all
       select p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace
         and has_function_privilege('authenticated', p.oid, 'execute')
       order by name`
    );
    expect(open.map((row) => row.name)).toEqual(['is_hidden', 'is_member', 'shares_group_with']);
  });
});

describe('keeping the poster of a reported idea', () => {
  const posterOf = async (ideaId: string) =>
    (await sql('select poster_id from private.reports where idea_id = $1', [ideaId])).map(
      (row) => row.poster_id
    );

  test('withdrawing the idea or leaving the group doesn’t avoid a ban', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat');
    const [ana, ben, cat] = people;
    const { id } = await post(ben, groupId);
    await ok(reportIdea(cat, id));
    await ok(ben.client.rpc('withdraw_idea', { p_idea_id: id }));
    await ok(ben.client.rpc('leave_group', { p_group_id: groupId }));
    expect(await resolve(await openReport(id), 'ban')).toBe('Removed, and the poster is banned.');
    expect(await ok(ben.client.rpc('am_i_banned'))).toBe(true);
    expect(await ok(ana.client.rpc('am_i_banned'))).toBe(false);
  });

  test('is erased by any decision, after 14 days, and with the account', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat');
    const [, ben, cat] = people;
    const dismissed = await post(ben, groupId);
    await ok(reportIdea(cat, dismissed.id));
    expect(await posterOf(dismissed.id)).toEqual([ben.id]);
    expect(await resolve(await openReport(dismissed.id), 'dismiss')).toBe('Dismissed.');
    expect(await posterOf(dismissed.id)).toEqual([null]);

    const [recent, old] = [await post(ben, groupId), await post(ben, groupId)];
    for (const { id } of [recent, old]) await ok(reportIdea(cat, id));
    await sql(
      `update private.reports set created_at = now() - interval '15 days' where idea_id = $1`,
      [old.id]
    );
    await sql(
      `update private.reports set resolved_at = now() - interval '31 days' where idea_id = $1`,
      [dismissed.id]
    );
    await sql('select private.forget_old_reports()');
    expect(await posterOf(recent.id)).toEqual([ben.id]);
    expect(await posterOf(old.id)).toEqual([null]);
    expect(await posterOf(dismissed.id)).toEqual([]);

    await ok(ben.client.rpc('delete_account'));
    expect(await posterOf(recent.id)).toEqual([null]);
    expect(await resolve(await openReport(recent.id), 'ban')).toMatch(/nobody was banned/);
  });

  test('a plan has no poster on record, but can still be removed', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat', 'Dev');
    const [ana, ben, cat, dev] = people;
    const idea = await post(ana, groupId);
    await go(ben, idea);
    await go(cat, idea);
    await ok(reportIdea(dev, idea.id));
    expect(await ok(dev.client.from('plans').select('idea_id'))).toEqual([]);
    expect(await ok(cat.client.from('plans').select('idea_id'))).toHaveLength(1);
    expect(await sql('select kind from private.open_reports where id = $1', [
      await openReport(idea.id),
    ])).toEqual([{ kind: 'plan' }]);
    expect(await resolve(await openReport(idea.id), 'ban')).toMatch(/nobody was banned/);
    expect(await ok(cat.client.from('plans').select('idea_id'))).toEqual([]);
  });
});

describe('reporting', () => {
  test('is refused for outsiders, your own idea, a repeat, bad reasons and signed-out people', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben');
    const [ana, ben] = people;
    const outsider = (await makeGroup('Olu')).people[0];
    const { id } = await post(ana, groupId);
    const hidden = await reportIdea(outsider, id);
    expect(hidden.error?.message).toBe('nothing_to_report');
    expect(hidden.error).toEqual((await reportIdea(outsider, crypto.randomUUID())).error);
    expect(await errorOf(reportIdea(ana, id))).toBe('own_idea');
    expect(await errorOf(reportIdea(ben, id, { p_reason: 'dull' }))).toMatch(/check/);
    await ok(reportIdea(ben, id));
    expect(await errorOf(reportIdea(ben, id))).toBe('nothing_to_report');
    const member = { p_group_id: groupId, p_user_id: ana.id, p_reason: 'abuse' };
    expect(await errorOf(outsider.client.rpc('report_member', member))).toBe('nothing_to_report');
    expect(await errorOf(ana.client.rpc('report_member', member))).toBe('nothing_to_report');

    const anon = appClient();
    const calls = {
      report_idea: { p_idea_id: id, p_reason: 'abuse' },
      report_member: member,
      remove_member: { p_group_id: groupId, p_user_id: ben.id },
      removed_members: { p_group_id: groupId },
      allow_back: { p_group_id: groupId, p_user_id: ben.id },
      am_i_banned: {},
    };
    for (const [name, args] of Object.entries(calls)) {
      expect(await errorOf(anon.rpc(name, args)), name).toMatch(/permission denied/);
    }
  });

  test('stops counting the reporter towards a plan', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat');
    const idea = await post(people[0], groupId);
    await go(people[1], idea);
    await ok(reportIdea(people[1], idea.id));
    await go(people[2], idea);
    expect(await sql('select 1 from public.plans where idea_id = $1', [idea.id])).toEqual([]);
  });

  test('is limited to 20 a day', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben');
    const report = () =>
      people[1].client.rpc('report_member', {
        p_group_id: groupId,
        p_user_id: people[0].id,
        p_reason: 'spam',
      });
    await ok(report());
    await sql(
      `insert into private.reports (group_id, content, reason, note, reporter_id)
       select $1, 'x', 'spam', '', $2 from generate_series(1, 19)`,
      [groupId, people[1].id]
    );
    expect(await errorOf(report())).toBe('too_many_reports');
  });

  test('a banned member loses all access; a banned owner also loses the group', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat');
    const [ana, ben, cat] = people;
    const report = async (user: TestUser) => {
      await ok(
        cat.client.rpc('report_member', {
          p_group_id: groupId,
          p_user_id: user.id,
          p_reason: 'threat',
        })
      );
      const [{ id }] = await sql(
        'select id from private.reports where member_id = $1 and resolved_at is null',
        [user.id]
      );
      return id as string;
    };
    const aboutBen = await report(ben);
    await expect(resolve(aboutBen, 'remove')).rejects.toThrow(/about a member/);
    expect(await resolve(aboutBen, 'ban')).toBe('Banned.');
    for (const table of ['groups', 'memberships', 'ideas', 'plans']) {
      expect(await ok(ben.client.from(table).select()), table).toEqual([]);
    }
    expect(await ok(ben.client.from('profiles').select('name'))).toEqual([{ name: 'Ben' }]);
    expect(await errorOf(ben.client.rpc('create_group', { p_name: 'New' }))).toBe('banned');
    expect(await errorOf(ben.client.rpc('get_invite', { p_group_id: groupId }))).toBe('banned');

    await resolve(await report(ana), 'ban');
    expect(await memberNames(cat, groupId)).toEqual(['Ben', 'Cat']);
    expect((await sql('select owner_id from public.groups where id = $1', [groupId]))[0].owner_id).toBe(
      ben.id
    );
  });

  test('deleting a banned account works, and the same email stays banned', async () => {
    const { people } = await makeGroup('Ana');
    const [ana] = people;
    const [{ email }] = await sql('select email from auth.users where id = $1', [ana.id]);
    await sql('select private.ban($1)', [ana.id]);
    await ok(ana.client.rpc('delete_account'));
    expect(await sql('select 1 from auth.users where id = $1', [ana.id])).toEqual([]);
    const again = await createUser(null);
    everyone.push(again);
    await sql('update auth.users set email = $1 where id = $2', [email, again.id]);
    expect(await errorOf(again.client.rpc('set_name', { p_name: 'Ana' }))).toBe('banned');
  });
});

describe('removing a member', () => {
  test('only the owner can, and the person can’t read the group or rejoin until allowed', async () => {
    const { groupId, people, code } = await makeGroup('Ana', 'Ben', 'Cat');
    const [ana, ben, cat] = people;
    const args = { p_group_id: groupId, p_user_id: ben.id };
    for (const action of ['remove_member', 'allow_back']) {
      expect(await errorOf(cat.client.rpc(action, args))).toBe('not_the_owner');
    }
    expect(await errorOf(cat.client.rpc('removed_members', { p_group_id: groupId }))).toBe(
      'not_the_owner'
    );
    expect(await errorOf(ana.client.rpc('remove_member', { ...args, p_user_id: ana.id }))).toBe(
      'cant_remove_yourself'
    );

    await ok(ana.client.rpc('remove_member', args));
    expect(await ok(ben.client.from('groups').select())).toEqual([]);
    expect(await ok(ben.client.from('memberships').select())).toEqual([]);
    expect(await errorOf(ben.client.rpc('join_group', { p_code: code }))).toBe('invite_invalid');
    const invite = await getInvite(ana, groupId);
    expect(invite.code).not.toBe(code);
    expect(await errorOf(ben.client.rpc('join_group', { p_code: invite.code }))).toBe(
      'removed_from_group'
    );
    expect(await ok(ana.client.rpc('removed_members', { p_group_id: groupId }))).toEqual([
      { user_id: ben.id, name: 'Ben' },
    ]);

    await ok(ana.client.rpc('allow_back', args));
    await ok(ben.client.rpc('join_group', { p_code: invite.code }));
    expect(await memberNames(ana, groupId)).toEqual(['Ana', 'Ben', 'Cat']);
  });

  test('leaves their ideas in place, so the owner can’t test who posted what', async () => {
    const { groupId, people } = await makeGroup('Ana', 'Ben', 'Cat', 'Dev');
    const [ana, ben, cat, dev] = people;
    await post(ben, groupId, 'By Ben');
    await post(cat, groupId, 'By Cat');
    const plan = await post(dev, groupId, 'Plan');
    await go(ben, plan);
    await go(cat, plan);
    const ideas = () => ok(ana.client.from('ideas').select().order('id'));
    const before = await ideas();
    await ok(ana.client.rpc('remove_member', { p_group_id: groupId, p_user_id: ben.id }));
    expect(await ideas()).toEqual(before);
    const going = await ok(ana.client.from('attendees').select('user_id'));
    expect(going.map((row) => row.user_id).sort()).toEqual([cat.id, dev.id].sort());
  });
});

describe('filtering', () => {
  test('refuses blocked words wherever people type something others see', async () => {
    const { groupId, people } = await makeGroup('Ana');
    const [{ client }] = people;
    const slot = [new Date(Date.now() + 86_400_000).toISOString()];
    const idea = { p_group_id: groupId, p_title: 'Fine', p_slots: slot };
    const bad = 'go kill yourself';
    expect(await errorOf(client.rpc('post_idea', { ...idea, p_title: bad }))).toBe('blocked_words');
    expect(await errorOf(client.rpc('post_idea', { ...idea, p_place: bad }))).toBe('blocked_words');
    expect(await errorOf(client.rpc('post_idea', { ...idea, p_details: bad }))).toBe(
      'blocked_words'
    );
    expect(await errorOf(client.rpc('set_name', { p_name: bad }))).toBe('blocked_words');
    expect(await errorOf(client.rpc('create_group', { p_name: bad }))).toBe('blocked_words');
    expect(await ok(client.from('ideas').select())).toEqual([]);
  });

  test.each([
    ['K1ll  your$elf', true],
    ['KÍLL-yourself!', true],
    ['kill\u200b yourself', true],
    ['I’m gonna kill you', true],
    ['Trip to Niger', false],
    ['This hike will kill you, it’s so steep', false],
    ['Skills workshop, then a damn good curry', false],
    ['Scunthorpe v Grimsby, 3pm', false],
    ['Van Dyke exhibition with Kike', false],
  ])('%s', async (text, blocked) => {
    const [row] = await sql('select private.is_blocked_text($1) as blocked', [text]);
    expect(row.blocked).toBe(blocked);
  });
});

test('a report emails whoever runs Tacet, without saying what or who', async () => {
  const got: { key?: string; body: string }[] = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    got.push({ key: request.headers.authorization, body });
    response.end('{}');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    await sql(`select vault.create_secret('test-key', 'resend_api_key')`);
    await sql(
      `insert into private.report_email (url, sender, recipient)
       values ($1, 'reports@example.com', 'owner@example.com')`,
      [`http://127.0.0.1:${(server.address() as AddressInfo).port}`]
    );
    const { groupId, people } = await makeGroup('Ana', 'Ben');
    const { id } = await post(people[0], groupId, 'Secret title');
    await ok(reportIdea(people[1], id, { p_note: 'Secret note' }));
    await expect.poll(() => got.length, { timeout: 10_000 }).toBe(1);
    expect(got[0].key).toBe('Bearer test-key');
    expect(JSON.parse(got[0].body)).toMatchObject({
      from: 'reports@example.com',
      to: ['owner@example.com'],
    });
    expect(got[0].body).not.toMatch(new RegExp(`Secret|Climbers|Ana|Ben|${id}`));
  } finally {
    await sql('delete from private.report_email');
    await sql(`delete from vault.secrets where name = 'resend_api_key'`);
    server.close();
  }
});
