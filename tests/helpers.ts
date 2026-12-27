import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';

const options = { auth: { persistSession: false, autoRefreshToken: false } };

/** A client like the app's: publishable key only. */
export const appClient = () => createClient(inject('url'), inject('publishableKey'), options);

/** Bypasses every access rule. Only for making and removing test users. */
export const admin = () => createClient(inject('url'), inject('secretKey'), options);

export type TestUser = { id: string; name: string; client: SupabaseClient };

export async function createUser(name: string | null): Promise<TestUser> {
  const email = `test-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { data, error } = await admin().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  const client = appClient();
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  if (name) await ok(client.rpc('set_name', { p_name: name }));
  return { id: data.user.id, name: name ?? '', client };
}

/** Runs SQL as the database owner, to arrange things the app can't do. */
export async function sql(text: string, params: unknown[] = []) {
  const db = new pg.Client(inject('dbUrl'));
  await db.connect();
  try {
    return (await db.query(text, params)).rows;
  } finally {
    await db.end();
  }
}

export async function removeUsers(users: (TestUser | undefined)[]) {
  const ids = users.flatMap((u) => (u ? [u.id] : []));
  await sql(
    `delete from public.groups g where exists (
       select 1 from public.memberships m where m.group_id = g.id and m.user_id = any($1))`,
    [ids]
  );
  await sql('delete from auth.users where id = any($1)', [ids]);
}

/** Unwraps a Supabase result, throwing if it failed. */
export async function ok<T>(
  request: PromiseLike<{ data: T; error: { message: string } | null }>
): Promise<NonNullable<T>> {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

export async function errorOf(request: PromiseLike<{ error: { message: string } | null }>) {
  return (await request).error?.message ?? null;
}

export const getInvite = async (user: TestUser, groupId: string) =>
  (await ok(user.client.rpc('get_invite', { p_group_id: groupId }).single())) as {
    code: string;
    expires_at: string;
  };
