import { randomUUID } from 'node:crypto';
import { afterAll, expect, inject, test } from 'vitest';

import { appClient, errorOf, sql } from './helpers';

const email = `test-${randomUUID()}@example.com`;
afterAll(() => sql('delete from auth.users where email = $1', [email]));

/** Reads the newest email to this address from the local fake inbox. */
async function newestCode(count: number) {
  const mail = inject('mailUrl');
  for (let i = 0; i < 40; i++) {
    const list = await (
      await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json();
    if (list.messages.length >= count) {
      const id = list.messages[0].ID;
      const { HTML } = await (await fetch(`${mail}/api/v1/message/${id}`)).json();
      return { html: HTML as string, code: /\b\d{6}\b/.exec(HTML.replace(/<[^>]+>/g, ' '))?.[0] };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('The email never arrived');
}

test('new and returning people sign in with an emailed code that works once', async () => {
  let firstId: string | undefined;
  for (const visit of [1, 2]) {
    const client = appClient();
    expect(await errorOf(client.auth.signInWithOtp({ email }))).toBeNull();
    const { html, code } = await newestCode(visit);
    expect(html).not.toContain('href');

    const wrong = code === '000000' ? '111111' : '000000';
    expect(await errorOf(client.auth.verifyOtp({ email, token: wrong, type: 'email' }))).toMatch(
      /expired or is invalid/
    );
    const { data, error } = await client.auth.verifyOtp({ email, token: code!, type: 'email' });
    expect(error).toBeNull();
    firstId ??= data.user?.id;
    expect(data.user?.id).toBe(firstId);

    expect(
      await errorOf(appClient().auth.verifyOtp({ email, token: code!, type: 'email' }))
    ).toMatch(/expired or is invalid/);
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
});
