import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    url: string;
    publishableKey: string;
    secretKey: string;
    dbUrl: string;
    mailUrl: string;
  }
}

/** Reads the local backend's addresses and keys, so no secret is kept in a file. */
export default function setup(project: TestProject) {
  let env: Record<string, string>;
  try {
    const out = execFileSync('npx', ['supabase', 'status', '--output-format', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    env = JSON.parse(out).env;
  } catch {
    throw new Error('The local backend isn’t running. Start it with: npm run db:start');
  }
  // These tests create and delete users, so never let them near a real project.
  for (const url of [env.API_URL, env.DB_URL]) {
    if (new URL(url).hostname !== '127.0.0.1') throw new Error('Tests only run locally.');
  }
  project.provide('url', env.API_URL);
  project.provide('publishableKey', env.PUBLISHABLE_KEY);
  project.provide('secretKey', env.SECRET_KEY);
  project.provide('dbUrl', env.DB_URL);
  project.provide('mailUrl', env.MAILPIT_URL);
}
