import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, test } from 'vitest';

import { isDemoEmail } from '@/lib/demo';

import { admin, appClient, errorOf, ok, sql } from './helpers';

const REVIEWER = 'reviewer@tacetplans.com';
const emails = [REVIEWER, 'demo-alex@tacetplans.com', 'demo-sam@tacetplans.com'];
const password = randomUUID();

const resetDemo = async () =>
  sql(await readFile(new URL('../supabase/demo/reset-demo.sql', import.meta.url), 'utf8'));

async function removeDemo() {
  await sql(
    `delete from public.groups where owner_id in (select id from auth.users where email = any($1))`,
    [emails]
  );
  await sql('delete from auth.users where email = any($1)', [emails]);
}

beforeAll(removeDemo);
afterAll(removeDemo);

test('only the demo address gets the password box', () => {
  expect(isDemoEmail(' Reviewer@TacetPlans.com ')).toBe(true);
  expect(isDemoEmail('friend@example.com')).toBe(false);
  expect(isDemoEmail('reviewer@tacetplans.com.example.com')).toBe(false);
});

test('the reviewer signs in, owns only the Demo group and completes a plan', async () => {
  await expect(resetDemo()).rejects.toThrow(/Create the three demo users first/);
  for (const email of emails) {
    const { error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
    expect(error).toBeNull();
  }
  await resetDemo();
  await resetDemo(); // running it again replaces the group instead of adding another

  const client = appClient();
  expect(
    await errorOf(client.auth.signInWithPassword({ email: REVIEWER, password: 'wrong' }))
  ).toMatch(/Invalid login credentials/);
  const { data: session } = await client.auth.signInWithPassword({ email: REVIEWER, password });
  const reviewer = session.user?.id;

  expect(await ok(client.from('groups').select('name, owner_id'))).toEqual([
    { name: 'Demo', owner_id: reviewer },
  ]);
  expect(await ok(client.from('memberships').select('user_id'))).toHaveLength(3);
  expect(await ok(client.from('plans').select('idea_id'))).toHaveLength(1);

  const [idea] = await ok(
    client.from('ideas').select('id, time_slots(id)').eq('title', 'Bowling night')
  );
  const slots = idea.time_slots.map((slot) => slot.id);
  expect(await errorOf(client.rpc('respond', { p_idea_id: idea.id, p_slot_ids: slots }))).toBeNull();
  expect(await ok(client.from('plans').select('idea_id'))).toHaveLength(2);
});
