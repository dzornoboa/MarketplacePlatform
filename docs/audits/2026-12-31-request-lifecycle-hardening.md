# Request lifecycle hardening — 31 December 2026

## Intended behavior
- One member-initiated request per **opportunity** across Express Interest/Deal Request, listing-linked Connection Request, and Match Introduction.
- A general networking request is unique for the member pair, regardless of connection intent or direction.
- No requests, introductions, or following oneself or one's own opportunity.
- Submitting another request is allowed only when every prior request for that opportunity/pair was **withdrawn**. Declined requests remain locked; they do not reset on decline.
- An accepted connection is not reopened. Staff approval and creation of subsequent monitored Deal Room activity must continue as normal.
- Server actions validate before calling Supabase RPCs, and pages hide inappropriate forms; the SQL migration is the needed transactional safeguard for concurrent submissions and direct RPC calls.

## Changes on this branch
1. `lib/requests/eligibility.ts` shared lifecycle predicates and `tests/request-eligibility.test.ts`.
2. Server action checks in `app/dashboard/opportunities/actions.ts`, `app/dashboard/feed/actions.ts`, `app/dashboard/introductions/actions.ts`.
3. Reusable status behavior applied to Listing Detail, Listings, Home Feed, Matches and Match Access Requests.
4. Database migration `supabase/migrations/20261231080000_guard_single_request_and_self_interactions.sql`, requiring review and staging application.
5. Self-follow prevented at both action and database trigger boundaries.

## Required release validation before applying migration or merging
- Test actual production RPC implementations in staging: `submit_deal_request`, `withdraw_deal_request`, `request_connection`, `respond_to_connection`, `request_introduction`, `withdraw_introduction`, `toggle_follow`. Their definitions cannot currently be read because the Supabase connection refuses SQL diagnostics.
- Verify triggers do not disrupt staff-created introductions, accepted connections, deal-room creation, and notification workflows; test withdrawal/retry against any unique constraints that may reuse the original row.
- Create test Investor, Business, WTC Accra and WTCA member accounts with distinct IDs but potentially identical names. Test self restrictions by ID, not display name.
- Exercise double-click/concurrent submit, same user from two tabs, duplicate across different entry points, declined vs withdrawn, approved/accepted status, direct RPC calls, and RLS.
- Run `npm run test:unit`, `npm run typecheck`, `npm run build`, npm dependency audit, CodeQL and Vercel preview. Do not claim database enforcement is live until migration applies successfully.

## Non-goals
- No account or user deletion; duplicate display names do not prove duplicate accounts.
- No changes to live subscription pricing, RLS grants, money movement, or success fee settlement.
