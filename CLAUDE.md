# Tacet

A private iOS app where friends post ideas anonymously, opt in secretly, and hear about a plan
only once enough of them are in. `spec.md` has the product rules, `README.md` covers setup, and
`supabase/README.md` covers dealing with reports.

@AGENTS.md

`AGENTS.md` is general Expo guidance. Where it differs from this file, follow this file: Tacet is
iOS only, so don't add Android or web support unless asked.

## Anonymity comes first

Nobody may learn who posted an idea, who answered an open one, or how many have. This covers the
group, its owner, someone who reports an idea, and whoever deals with the report. Before any change
to data, notifications, errors or logs, check that it doesn't leak this indirectly:

- **Something vanishing:** ideas stay when their poster leaves, is removed or deletes their account.
  A banned person's name stays in the group.
- **Who gets notified:** the poster gets the "New idea" notification too, with the same words.
- **Timing and order:** no "posted at" or "joined at" on the ideas, plans or attendees the app can
  read. Insert attendees sorted by user id.
- **Errors:** fail the same way whether something is gone, someone else's or never existed.

The server enforces all of this. Hiding something only in the app isn't enough, because the app must
never receive it. If a request would weaken anonymity, say so before building it.

## Database

- The app only reads tables, through row-level security. Every change goes through a
  `security definer` function in `public`, called with `supabase.rpc`.
- Secret data (authors, responses, reports, bans, push tokens) lives in the `private` schema, which
  the API doesn't expose.
- Never edit a migration that is on `main`: it has been applied to the hosted project. Add a new one,
  and copy the latest version of a function before replacing it, since later files redefine earlier ones.
- New tables: turn on row-level security, revoke everything, then grant only `select` where needed.
- New functions: `set search_path = ''`, revoke `execute` from `public`, `anon` and
  `authenticated`, then grant it to `authenticated` only if the app or an access rule needs it.
  Functions that change data start with `private.require_user()`, which also stops banned people.
  `delete_account` is the one deliberate exception.
- Lock the group first, then the idea, everywhere. Any other order can deadlock.
- Raise short codes such as `idea_closed`, and add their wording to `src/lib/errors.ts`.
- Text that other people will see needs the `private.check_words` trigger.

## App code

- Reuse `Screen`, `Field`, `Button` and `ErrorText` from `src/components/form.tsx`, and `Card`,
  `ThemedText`, `useTheme` and `Spacing` for styling. Colors depend on whether something sits on the
  page or a card, so take them from `useTheme`. Check light and dark mode.
- Show errors with `errorMessage()`. Load screen data with `useOnFocus`, not `useFocusEffect`.
- Register each new screen in `src/app/_layout.tsx`, inside the right `Stack.Protected` guard.
- Write for friends, not developers: short, plain sentences with curly quotes (’ “ ”).
- Comments explain why, not what.

## Checks

Run `npm run typecheck`, `npm run lint` and `npm test` before opening a pull request. CI runs them too.

- Tests need the local backend: `npm run db:start`, then `npx supabase migration up` after adding a
  migration. It refuses to start as root, so in a cloud container use an ordinary user.
- For one test: `npx vitest run tests/plans.test.ts -t "part of its name"`.
- Tests use the same API as the app. A database change needs tests for what it allows and for what it
  refuses: outsiders, signed-out people and, where it matters, simultaneous taps.
- The app itself only runs on a Mac. If you couldn't try a screen, say so.

## Ask Ryan first

- Merging, `npm run website:deploy`, and EAS builds or submissions.
- Anything that touches the hosted Supabase project. Give Ryan the SQL or steps to run instead.
- `npm run db:reset` on Ryan's Mac, because it erases local data.

Never commit a secret. The publishable keys in `config/hosted.env` and `eas.json` are meant to be public.

## Keep these in step

- Product rules changed: `spec.md`.
- Data stored, shared or kept for longer: `website/public/privacy.html`.
- New steps for the hosted project: `README.md` or `supabase/README.md`, and the pull request.
