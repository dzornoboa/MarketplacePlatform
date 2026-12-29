# WTC Accra Marketplace — dashboard, role, page and design audit
**Review date:** 29 December 2026  
**Base:** `dzornoboa/MarketplacePlatform` main as inspected on this date.  
**Method:** Source-level review of the route tree, shared layouts, navigation, role guards, key dashboard pages, database types, and existing tests; review of the Network, Matches, Opportunities, Deal Room and Billing screenshots provided by the product owner. **Not** a completed signed-in browser test or live Supabase/RLS audit. Do not describe untested workflows as passed.

## 1. Page inventory and ownership
The repo exposes **81 page.tsx routes**: 27 member-dashboard pages, 23 admin/staff-console pages, 7 editor pages, 8 auth pages, and 16 public/other pages. These counts are route inventory, **not** a claim that 81 screens were exercised in a browser.

| Workspace | Audience and important routes | Source guard / status |
|---|---|---|
| Investor | /dashboard, /dashboard/mandate, /dashboard/matches, /dashboard/opportunities, /dashboard/network, /dashboard/deal-rooms, /dashboard/billing | Require authenticated member; marketplace/posting gates depend on DB access state. |
| Business | Same core pages; project funding requests and supplier/buyer listings | Same authenticated member shell; listing intent should represent the deal, not participant registration label. |
| WTC Accra Member / WTCA Member | Same member shell with separate membership verification | Two internal affiliations; common commercial category. |
| Trade Officer | /admin/deals, /admin/opportunities, /admin/matching, /admin/introductions, /admin/reports | Capability-based. Confirm direct-route and server-action authorization with real test identities. |
| Verification Officer | /admin/verification, /admin/users | Capability-based. Ensure access to financial controls is not accidentally exposed. |
| Finance | /admin/payments, /admin/subscriptions, /admin/deals-finance, /admin/reports | Capability-based. Separate access from settlement authority and approvals. |
| Support | /admin/support | Capability-based. Test no access to financial data via direct routes or APIs. |
| Content Manager | /editor, /editor/news, /editor/pages, /editor/builder, /editor/settings | Content capability. |
| Admin / Super Admin | /admin, /admin/audit, /admin/backups, /admin/security-monitor, /admin/super | Admin-role/MFA and delegated capabilities. Confirm sensitive actions require server-side validation. |
| Public / Authentication | /, /membership, /opportunities, /news, /register, /login, /verify-email, /reset-password | Public and auth routing should be checked at desktop/tablet/mobile breakpoints. |

## 2. Confirmed source-level defects addressed in this branch
**F01, High — outdated subscription prices in access-denied messages.** `lib/auth/access.ts` quoted US$1,000 for Business, US$500 for WTC Accra Member and US$1,500 for WTCA Member even when the active billing database could differ. Removed hard-coded legacy prices and pointed members to their current billing page. Added a regression unit test. *The database pricing migration itself is not part of this patch.*

**F02, High — mixed-currency member pipeline metric.** `app/dashboard/page.tsx` summed `capital_required` without accounting for original currency and also counted investor offers as capital sought. Replaced with published `seeking_investment` listings and verified USD values; unconverted non-USD listings are explicitly excluded. Shows only a USD aggregate.

**F03, High — received-interest KPI not explicitly scoped to owned listings.** The member dashboard's interest count used a generic query depending on RLS visibility. Scoped displayed received-deal totals and chart to IDs of opportunities owned by the account. Count of open interest derives from that filtered set; confirm status semantics during user acceptance testing.

**F04, High — Admin payment total could add different currencies.** `app/admin/page.tsx` added `payments.amount` without checking `currency`, then formatted the result as USD. Now it totals USD payments only and warns how many non-USD payments were excluded. This is not a currency-conversion or revenue-recognition system.

**F08, High — Admin Insights counted all USD listings as capital sought.** The insights calculation included Investor Deals (capital offered) and omitted converted non-USD opportunities. It now sums published seeking-investment listings using recorded USD amounts (or original amount only when native USD), avoiding inflated funding figures. Other currencies without a trusted conversion remain excluded.

**F05, Low — active navigation semantics.** Added `aria-current="page"` to active links in the member top navigation; the staff sidebar already supplies it.

## 3. Remaining confirmed gaps and review priorities
| ID | Priority | Pages | Finding / required next step |
|---|---|---|---|
| R01 | **P0 commercial** | Membership, register, billing, checkout, subscriptions, access policies | Proposed Investor $1,500/year and 1% success fee for all categories must reconcile with actual subscription_plans, checkout, RLS and contract rules. Production pricing was previously observed to differ; **not reverified on 29 Dec** due denied Supabase access. Do not change live charges without a reviewed migration. |
| R02 | **P0 financial** | Admin Deals & Finance, close Deal Room, payments | Closed-deal success-fee calculations are **not** invoices, collections, or settlement ledger. Add legally accepted fee agreement, one liable payer, verified closure, invoices, allocations, disputes, reconciliation and independent approvals. |
| R03 | **P1 functional** | Matches, mandate | Existing screenshot showed refresh error. Page now offers explicit refresh and retains saved matches, but the root cause of `refresh_my_matches` is still unverified without DB function/log access. |
| R04 | **P1 product** | Register, Profile, Network directory, search | Investment band stored in auth user metadata; profiles database types lack searchable `investment_band`. Build protected canonical field and search/filter API before claiming directory-wide matching. Never use user-editable metadata for authorization. |
| R05 | **P1 scale** | Network, admin users, reports | Member directory RPC returns maximum 200 records. New 6/12-item pager operates in memory, not as server-backed cursor pagination. Upgrade search to true server pagination and total count for growth beyond 200. |
| R06 | **P1 operational** | Admin overview and finance register | Admin tally uses `limit(5000)`; Deal Rooms register uses `limit(1000)`. Counts and totals can truncate with scale. Use database count/aggregation and paged fetch, and visibly mark incomplete aggregates. |
| R07 | **P1 privacy** | Member directory, profile, Deal Room participants | Duplicate display names appear in screenshots; they may be distinct authorized identities. Check account IDs, verification, employment and membership status before any merge/removal. Avoid displaying sensitive profile fields to unauthorized viewers. |
| R08 | **P1 authorization** | Investor, Business and WTCA posting; Trade/Finance/Verification/Admin | Validate all combinations of `offering_investment` and `seeking_investment` intents against both route and server-action/RLS permissions. Public badge must derive from **deal intent**, not membership type. |
| R09 | **P2 usability** | Network, Deals, Listings, Reports | Generic `AutoPagination` hides DOM items 40 at a time. New Network paging uses a separate component but other pages still need server pagination, loading states and count integrity tests. |
| R10 | **P2 accessibility** | Dashboard Nav, cards, modals and forms | Complete keyboard-only, 200% zoom, WCAG text contrast, screen-reader status, filter announcement, focus trap, icon-label and accessible validation audit. Source-only audit cannot verify rendered contrast or focus behavior. |
| R11 | **P2 responsive design** | Member shell, Admin shell, Editor, auth and public pages | Check 375px/768px/1024px/1440px widths, long company names, dense financial tables, large currencies, empty cards, notifications, menu overlays and font scaling. Standardize nav/button/alert/card spacing with existing WTC navy, orange, white and Open Sans tokens. |
| R12 | **P2 reliability** | Notifications, chat, deal room uploads, documents | Verify actual signed-in flows, long messages, attachment limits, realtime updates, pagination and retry behavior; no authenticated browser access during this review. |
| R13 | **P2 content** | Insights, Admin and Editor | Admin dashboard renders multiple live KPI queries with .throwOnError; empty/error fallback for a single failed report needs a graceful boundary, plus real metrics validation. Editor changes should have draft/preview/publish rollback tests. |

## 4. Design review standards
- One coherent visual language across member, staff, editor and public screens: navy primary, orange action, white surface, consistent WTC Accra typography and spacing.
- Distinguish **identity** (Investor / Business / WTC Accra Member / WTCA Member) from **listing intent** (Investor Deal or Business Deal), and distinguish **calculated success fee** from **paid fee**.
- Filters and pagination must be independent, keyboard operable, preserve user choices and display accurate totals.
- Provide consistent title, explanation, breadcrumb/back link where useful, primary CTA, empty state, loading state, error with recovery, and permissions explanation on each page.
- Mobile tables should scroll horizontally without forcing page overflow. Avoid hidden clipping and duplicate cards; all links and buttons should be labelled.
- Do not add placeholder/mock financial numbers to production dashboards. Do not hard-code prices, exchange rates or permission grants.

## 5. Validation and acceptance matrix
### Automated validation (for this PR)
- `npm audit --omit=dev --audit-level=high`
- `npm run test:unit` (includes access copy regression)
- `npm run typecheck`
- `npm run build`
- GitHub CodeQL security workflow
- Vercel preview and main deployment check before claiming release.

### Required authenticated test matrix (not completed)
Create test accounts representing an Investor, Business, WTC Accra Member, WTCA Member, Trade Officer, Verification Officer, Finance Officer, Support, Content Manager, Admin and Super Admin. Exercise each accessible page and forbidden route, registration, verification, posting and discovery, request and approval, Deal Room chat/uploads, payments and reports. Run at 375/768/1440 widths, keyboard and screen-reader checks. Verify payment flows only in sandbox and confirm server-side records. Test anonymous access, role escalation attempts and direct API invocation with RLS. Capture network and console errors.

### Access limitations
Supabase diagnostic SQL returned a permission error and Vercel account access did not authorize the project's runtime log inspection in this conversation. The Browser connection is not available without an originating browser session. These restrictions block real database/RLS verification and screenshot-based authenticated viewport testing. No real customer data or live billing was altered during this audit.

## 6. Release rule
Ship the low-risk source fixes only after CI/preview pass. Keep P0 commercial changes in a separate reviewed migration/PR. Source-level checks do not substitute for production security, payment reconciliation or user-acceptance testing.

## 7. Complete page-source inspection follow-up
Every one of the **81** `app/**/page.tsx` files in the route inventory was individually loaded for a static presence check of error handling, empty states and server-side guards. This **does not** prove that 81 pages load correctly under real sessions or look correct at every viewport.

- All 27 member page modules include an authenticated guard call; all 7 editor page modules require the content capability. The 23 admin pages use staff/capability guards, except the legacy `/admin/bids` route which simply redirects to `/admin/deals` under its protected layout.
- OAuth consent is intentionally public at the route level and checks the Supabase user session before presenting a valid authorization request.
- Member and staff reports, Admin Insights, and the Site Builder do not all display their own error banners. Some delegate error handling to shared components or may throw to a Next.js error boundary; these paths require explicit failure-injection testing.
- **F07, P2 fixed in branch:** the staff sidebar described every staff identity as `WTC Accra Staff · WTC Accra Member` regardless of verified membership. It now labels the staff workspace without claiming a particular membership affiliation.
- **F06, P1 fixed in branch:** the editor Site Builder previously discarded errors from `site_content_blocks`, `site_content_items` and `site_settings` queries, which could render an apparently blank editor. It now fails closed with a retriable error screen, without inviting users to overwrite missing content.
- Auth and static public pages do not all include empty-state handling because some are document/detail pages where none is required. Static source flags alone are not accessibility findings.

This static pass is a triage inventory; final signoff needs browser, real-role and mobile tests as specified above.
