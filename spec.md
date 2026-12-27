# Tacet app spec

## Overview

A private app where friends suggest things to do, opt in secretly, and hear about a plan only once enough of them are in.

1. Someone posts an idea anonymously, with one or more time slots.
2. Friends privately tap “I’d go” (picking the slots that work) or “Not for me”.
3. When one slot reaches the minimum number of people, the app announces the plan and who’s going.

## Version 1 scope

**Build:** sign-in, private groups joined by invite link, a profile with interests, posting ideas, private responses, plan announcements and notifications.

**Leave for later:** app-suggested events (by interests, location and budget), calendar syncing, chat, payments and booking.

## Rules and privacy

- The poster picks the minimum number of people: default 3, never fewer than 3. The poster counts as “I’d go”.
- The first slot to reach the minimum becomes the plan. If several reach it at once, the earliest wins.
- Nobody ever sees who posted an idea, who responded to an open idea, or any counts.
- Once a plan is made, the group sees who’s going and others can join.
- “Not for me” hides the idea from that person’s feed only.
- If over a third of the people going drop out, ask those remaining whether it’s still on. With fewer than 2 left, it’s called off.
- An open idea expires quietly after its last time slot.
- A group's owner can remove a member. That person's ideas stay, so removing someone never shows what they posted.
- Anyone can report an idea, plan or member. Reports go to the person who runs Tacet, never to the group, and never show who posted. The poster of a reported idea is kept until the report is dealt with, for 14 days at most.
- A banned person loses all access, but their name stays in the group so that a ban doesn't show who posted.
- The server refuses ideas and names containing slurs, threats or sexual violence.

Enforce privacy on the server: the app must never receive other people’s responses or an idea’s author.

## Screens, data and tech

| Screen | What it does |
| --- | --- |
| Sign in and join | Email link sign-in, then join a group by invite |
| Ideas | Open ideas with “I’d go” and “Not for me” |
| New idea | Title, details, place, time slots, minimum people |
| Plans | Confirmed plans, who’s going, join or back out |
| Profile | Name, interests, notification settings |

**Data:** users, groups, memberships, ideas, time slots, responses, plans, attendees.

**Suggested tech:** an Expo (React Native and TypeScript) iOS app, tested through TestFlight, with Supabase for sign-in, database and access rules. Use Expo push notifications, and make email sign-in and invite links open the app.

## Build order

Claude Code: build one step at a time, and stop after each so it can be tried.

1. Project setup, sign-in, groups and invite links.
2. Posting ideas and the feed.
3. Private responses and the threshold check, run on the server so two taps at once can’t create two plans.
4. Plans screen, joining and backing out.
5. Notifications.
6. iOS build and TestFlight upload for friends to test.

**Done when:** tests show a plan appears exactly when a slot reaches the minimum, and no member can read others’ responses or an idea’s author.
