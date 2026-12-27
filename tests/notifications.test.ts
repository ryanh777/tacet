import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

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

type Message = { to: string; title: string; body: string; data: { url: string } };

// Stands in for Expo's push service.
let server: Server;
let sent: Message[] = [];
let receiptsAsked: string[] = [];
let sendStatus = 200;
const dead = new Set<string>();
const deadLater = new Set<string>();

let people: TestUser[];
let outsider: TestUser;
let groupId: string;
const tokens = new Map<string, string>();

const tokenOf = (user: TestUser) => tokens.get(user.id)!;
const newToken = () => `ExponentPushToken[${randomUUID()}]`;

beforeAll(async () => {
  server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text);
    const gone = { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } };
    response.setHeader('content-type', 'application/json');
    if (request.url === '/getReceipts') {
      receiptsAsked.push(...body.ids);
      const entries = body.ids.map((id: string) => [
        id,
        deadLater.has(id.slice('ticket-'.length)) ? gone : { status: 'ok' },
      ]);
      response.end(JSON.stringify({ data: Object.fromEntries(entries) }));
      return;
    }
    response.statusCode = sendStatus;
    if (sendStatus !== 200) {
      response.end('{}');
      return;
    }
    sent.push(...body);
    const tickets = body.map((m: Message) =>
      dead.has(m.to) ? gone : { status: 'ok', id: `ticket-${m.to}` }
    );
    response.end(JSON.stringify({ data: tickets }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await sql(
    `insert into private.push_config (url) values ($1)
     on conflict (only_row) do update set url = excluded.url`,
    [`http://127.0.0.1:${port}`]
  );

  [outsider, ...people] = await Promise.all(['Olu', 'Ana', 'Ben', 'Cat', 'Dev'].map(createUser));
  groupId = await ok(people[0].client.rpc('create_group', { p_name: 'Climbers' }));
  const { code } = await getInvite(people[0], groupId);
  for (const user of people.slice(1)) await ok(user.client.rpc('join_group', { p_code: code }));
  for (const user of [...people, outsider]) {
    tokens.set(user.id, newToken());
    await ok(user.client.rpc('register_push_token', { p_token: tokenOf(user) }));
  }
});

afterAll(async () => {
  await sql('delete from private.push_config');
  await sql('delete from private.push_batches');
  await sql('delete from private.push_tickets');
  await removeUsers([...people, outsider]);
  server.close();
});

beforeEach(async () => {
  await settle();
  sent = [];
});

/** Waits until every queued message has been answered. */
async function settle() {
  for (let i = 0; i < 100; i++) {
    const [{ waiting }] = await sql(
      `select count(*)::int as waiting from private.push_batches b
       where not exists (select 1 from net._http_response r where r.id = b.request_id)`
    );
    if (waiting === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Messages were never answered');
}

const recipients = () => sent.map((m) => m.to).sort();
const tokensOf = (users: TestUser[]) => users.map(tokenOf).sort();

async function postIdea() {
  const id: string = await ok(
    people[0].client.rpc('post_idea', {
      p_group_id: groupId,
      p_title: 'Bouldering',
      p_slots: [new Date(Date.now() + 86_400_000).toISOString()],
    })
  );
  const [slot] = await sql('select id from time_slots where idea_id = $1', [id]);
  await settle();
  return { id, slot: slot.id as string };
}
const respond = async (user: TestUser, id: string, slots: string[]) => {
  await ok(user.client.rpc('respond', { p_idea_id: id, p_slot_ids: slots }));
  await settle();
};
const act = async (user: TestUser, action: 'join_plan' | 'back_out', id: string) => {
  await ok(user.client.rpc(action, { p_idea_id: id }));
  await settle();
};

describe('who hears about what', () => {
  test('a new idea reaches the whole group, the poster included, with identical words', async () => {
    await postIdea();
    // Leaving the poster out would show who they are.
    expect(recipients()).toEqual(tokensOf(people));
    expect(new Set(sent.map(({ to, ...rest }) => JSON.stringify(rest))).size).toBe(1);
    expect(sent[0]).toMatchObject({
      title: 'Climbers',
      body: 'New idea: “Bouldering”',
      data: { url: `/group/${groupId}` },
    });
    expect(JSON.stringify(sent)).not.toMatch(new RegExp(`Ana|${people[0].id}`));
  });

  test('answers to an open idea are never mentioned; the plan is, once, to everyone', async () => {
    const { id, slot } = await postIdea();
    sent = [];
    await respond(people[1], id, [slot]);
    await respond(people[3], id, []);
    expect(sent).toEqual([]);

    await respond(people[2], id, [slot]);
    expect(recipients()).toEqual(tokensOf(people));
    expect(sent[0].body).toBe('It’s on: “Bouldering”. See when, and who’s going.');
  });

  test('drop-outs only reach the people still going', async () => {
    const { id, slot } = await postIdea();
    await respond(people[1], id, [slot]);
    await respond(people[2], id, [slot]);
    await act(people[3], 'join_plan', id);
    sent = [];

    await act(people[0], 'back_out', id);
    expect(sent).toEqual([]);
    await act(people[1], 'back_out', id);
    expect(recipients()).toEqual(tokensOf([people[2], people[3]]));
    expect(sent[0].body).toBe('Several people dropped out of “Bouldering”. Are you still in?');

    sent = [];
    await ok(people[2].client.rpc('still_in', { p_idea_id: id }));
    await act(people[2], 'back_out', id);
    expect(recipients()).toEqual(tokensOf([people[3]]));
    expect(sent[0].body).toBe('“Bouldering” is called off. Too many people dropped out.');
  });

  test('each kind can be switched off', async () => {
    const save = (ideas: boolean, plans: boolean) =>
      ok(
        people[3].client.rpc('save_settings', {
          p_interests: [' climbing ', '', 'climbing', 'films'],
          p_notify_ideas: ideas,
          p_notify_plans: plans,
          p_notify_changes: true,
        })
      );
    await save(false, true);
    expect(await ok(people[3].client.rpc('my_settings').single())).toEqual({
      interests: ['climbing', 'films'],
      notify_ideas: false,
      notify_plans: true,
      notify_changes: true,
    });
    const { id, slot } = await postIdea();
    expect(recipients()).toEqual(tokensOf(people.slice(0, 3)));

    await save(true, false);
    await respond(people[1], id, [slot]);
    sent = [];
    await respond(people[2], id, [slot]);
    expect(recipients()).toEqual(tokensOf(people.slice(0, 3)));
    await save(true, true);
  });
});

describe('phones', () => {
  test('a phone follows whoever signed in last, and stops when they sign out', async () => {
    const [ana, ben] = people;
    const token = newToken();
    await ok(ana.client.rpc('register_push_token', { p_token: token }));
    await ok(ben.client.rpc('register_push_token', { p_token: token }));
    const owner = () => sql('select user_id from private.push_tokens where token = $1', [token]);
    expect(await owner()).toEqual([{ user_id: ben.id }]);
    await ok(ana.client.rpc('remove_push_token', { p_token: token }));
    expect(await owner()).toHaveLength(1);
    await ok(ben.client.rpc('remove_push_token', { p_token: token }));
    expect(await owner()).toEqual([]);
  });

  test('phones without the app are forgotten, whether Expo says so at once or later', async () => {
    const [now, later] = [newToken(), newToken()];
    dead.add(now);
    deadLater.add(later);
    for (const token of [now, later]) {
      await ok(people[0].client.rpc('register_push_token', { p_token: token }));
    }
    const left = async () =>
      (
        await sql('select token from private.push_tokens where token = any($1)', [[now, later]])
      ).map((row) => row.token);

    await postIdea();
    await sql('select private.follow_up_pushes()');
    expect(await left()).toEqual([later]);

    await sql(`update private.push_tickets set created_at = now() - interval '16 minutes'`);
    await sql('select private.follow_up_pushes()');
    for (let i = 0; i < 50 && !receiptsAsked.includes(`ticket-${later}`); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    await sql('select private.follow_up_pushes()');
    expect(await left()).toEqual([]);
    expect(await sql('select * from private.push_tickets')).toEqual([]);
  });

  test('a failed send is tried again, at most three times', async () => {
    sendStatus = 503;
    await postIdea();
    const attempts = async () =>
      (await sql('select attempts from private.push_batches')).map((row) => row.attempts);
    await sql('select private.follow_up_pushes()');
    expect(await attempts()).toEqual([2]);
    await settle();

    sendStatus = 200;
    await sql('select private.follow_up_pushes()');
    await settle();
    expect(recipients()).toEqual(tokensOf(people));

    sendStatus = 503;
    await sql('select private.follow_up_pushes()');
    await postIdea();
    for (let i = 0; i < 3; i++) {
      await sql('select private.follow_up_pushes()');
      await settle();
    }
    expect(await attempts()).toEqual([]);
    sendStatus = 200;
  });
});

test('settings and phones are private, and closed to signed-out people', async () => {
  for (const table of ['settings', 'push_tokens', 'push_config', 'push_batches', 'push_tickets']) {
    expect(await errorOf(people[0].client.schema('private').from(table).select())).toMatch(
      /Invalid schema/
    );
    const [access] = await sql(`select has_table_privilege('authenticated', $1, 'select') as ok`, [
      `private.${table}`,
    ]);
    expect(access.ok).toBe(false);
  }
  const anon = appClient();
  const token = { p_token: newToken() };
  expect(await errorOf(anon.rpc('my_settings'))).toMatch(/permission denied/);
  expect(await errorOf(anon.rpc('register_push_token', token))).toMatch(/permission denied/);
  expect(
    await errorOf(people[0].client.rpc('register_push_token', { p_token: 'https://example.com' }))
  ).toMatch(/check/);
});
