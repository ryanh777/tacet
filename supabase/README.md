# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Dealing with reports

Aim to deal with each report within 24 hours. In the hosted project's SQL Editor:

```sql
select * from private.open_reports;
select private.resolve_report('the report id', 'dismiss');
```

The action is one of:

- `dismiss` – nothing changes in the app, except that the reporter still doesn't see the idea.
- `remove` – deletes the idea or plan. To the group it looks as if it was withdrawn.
- `ban` – also bans whoever posted it, or bans the member the report is about.

The list leaves out who posted and who reported. Opening `private.reports`, `private.bans` or
`private.idea_authors` directly would show you, so use the two commands above instead.

A banned person's name stays in their groups, because someone vanishing along with an idea would show
who posted it. A group's owner can remove them. The exception is a group's owner banned after a report
about them as a member: they leave that group, and someone else becomes its owner.

If someone banned gets in touch and it was a mistake, use the address they signed in with:

```sql
delete from private.bans where email_hash = private.email_hash('them@example.com');
```

Blocked words are regular expressions in `private.blocked_words`. Add or delete rows there, and no new
build is needed.

### Emails about reports

These need setting up once in the hosted project. Until then no email is sent, so check the list
yourself. Use a Resend API key that can only send, and a sender on a domain verified in Resend:

```sql
select vault.create_secret('the Resend API key', 'resend_api_key');
insert into private.report_email (sender, recipient)
values ('Tacet <reports@your-domain>', 'you@example.com');
```

Never commit the key.
