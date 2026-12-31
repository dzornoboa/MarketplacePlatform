# WTC Accra Marketplace AI Workspace — December 31, 2026

## Release scope
- Signed-in `/dashboard/ai-workspace` with conversational answers and six content tasks: chat, company profile, biography, news draft, member report and summary.
- Editable draft preview, copy, native DOCX export and PDF export.
- A prominent navigation entry for members and staff, plus a link from the floating help assistant.
- RLS-bound context: only the caller's own member profile, joined organizations, own opportunities and own investor mandates, each with limits.
- Staff MFA is required. The workspace has no write-capable AI tools and cannot approve, publish, send messages or transact money.
- Explicit unrelated-question guard and server-side platform-only prompt. External live web research is **not** connected; explain this rather than fabricate citations.
- Existing `/api/assistant` remains the rules-based, public-friendly FAQ and matching helper.

## What is not complete yet
1. Persistent conversation storage, saved drafts and regeneration/version history. Current chat state is in the client and is lost when the page reloads; download exported documents for retention.
2. Authenticated end-to-end generation requires an available `ANTHROPIC_API_KEY` in Vercel. Code/build tests do not prove provider credentials or model entitlement.
3. Full organization / member directory research, Deal Room summaries and unrestricted staff analytics are intentionally not exposed. Add capability-specific read tools and reviewed RLS before enabling.
4. Public internet research requires a controlled business-relevance/search integration, citation verification and privacy review.
5. Document generation is a basic branded text template. Formal corporate letterhead, logo embedding, styled sections, charts, pagination of Word tables and PDF typography require later iteration.
6. Fine-grained provider spend controls, daily per-user quotas, token telemetry and retention controls require backend configuration. The existing rate limiter can fail open when the server's rate-limit infrastructure is not configured.
7. No new finance, subscription, success-fee or administration controls are introduced.

## Signed-in testing
- Investor: report about own opportunities and mandates, ask a relevant question, request a bio.
- Business: draft company profile; ensure no other user's organizations or private matches leak into model input.
- WTC Accra/WTCA member: draft news; verify no automatic publication.
- Staff: without MFA gets 403; with MFA can use personal workspace, not all-administration data.
- Suspended/disabled/password-reset-required account: 403.
- Anonymous: 401 for generation and export.
- Empty, very long, invalid task, generic unrelated question; provider absent -> explicit 503.
- Verify generated DOCX opens in Microsoft Word and generated PDF opens in a PDF reader.
- Run the repository CI, security scan and Vercel preview. Live auth/API testing must pass before considering the workspace fully operational.

## Privacy and trust
The prompt and selected account records are sent to the configured language-model provider when generating content. Display a clear notice and ensure WTC Accra's privacy policy and provider terms permit this processing. Treat output as a draft, not verified investment/legal advice. Never include private documents or cross-tenant records in prompts without explicit authorized scope.
