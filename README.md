# Tacet

A private iOS app where friends suggest things to do, opt in secretly, and hear about a plan
only once enough of them are in. `spec.md` has the full description and build order.
Built so far: sign-in, groups and invites (step 1), posting ideas and the feed (step 2),
private responses that turn into plans (step 3), joining and backing out (step 4), and
notifications (step 5). Step 6 is the TestFlight release.

## Run it

You need a Mac with Apple silicon, Xcode and Node 22.13 or later.

```sh
npm install
cp .env.example .env.local   # first time only
npm run db:start             # local Supabase: no account or Docker needed
npm run ios                  # builds the app and opens the simulator; slow the first time
```

After that, `npm start` is enough unless a package with native code or `app.json` changes.

- `npm run start:hosted` runs the app against the hosted Supabase project, with real emails.
  `npm start` uses the local one.
- `npm run inbox` opens the fake inbox that catches sign-in emails.
- `npx supabase migration up` adds new tables after an update and keeps your data.
- `npm run db:stop` stops the backend and keeps its data. `npm run db:reset` erases the data.

## Turn on notifications in the hosted project

The server sends nothing until it knows where to send. Local development stays silent on
purpose, so this is done once by hand in each hosted Supabase project, after its migrations
are applied. In the Supabase dashboard, open the SQL Editor and run:

```sql
insert into private.push_config (url)
values ('https://exp.host/--/api/v2/push')
on conflict (only_row) do update set url = excluded.url;
```

Use that address exactly, with no slash or `/send` at the end: the server adds the rest.
It isn't a secret. Leave "enhanced push security" off in the Expo dashboard, because the
server doesn't send an Expo access token.

To check it, install the TestFlight build on an iPhone, turn on notifications, make a group with
only you in it and post an idea. Your phone should get "New idea" (the poster is notified too).

To stop all notifications, run `delete from private.push_config;`.

## Check it

`npm test` (needs the backend running), `npm run typecheck` and `npm run lint`.

## Where things are

- `src/app` – screens; the file path is the route
- `src/lib`, `src/components` – shared code
- `supabase/migrations` – tables, access rules and server functions
- `supabase/demo` – sets up the demo account for Apple's reviewer; the file explains how
- `website` – the invite page at tacetplans.com. `npm run website` previews it and
  `npm run website:deploy` publishes it
- `supabase/README.md` – dealing with reports, and setting up the emails about them
- `tests` – checks privacy, invites, ideas and plans through the same API the app uses
