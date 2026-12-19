# Sidewalk verification report — December 19, 2026

## Executed verification

| Suite | Result | Scope |
| --- | --- | --- |
| Backend Node test runner | 10 passed, 0 failed, 1 skipped | Actual Express HTTP routes against a deterministic database adapter; validation, signup/login, account collisions, expired/incorrect tokens, CORS, malformed JSON and limits, all post modes, cursor pagination, concurrent duplicate likes, unlike, comments, rate limits, public output |
| React component tests (Vitest + jsdom) | 13 passed, 0 failed | Guest browsing and auth gating; signup/signout; invalid login; text/image/both; invalid and oversized image; like/comment; optimistic rollback; pagination; network retry; invalid response; expired and corrupt session handling; inert text |
| Browser tests (Playwright, Chromium) | 12 passed, 0 failed | Actual React UI in Chromium with simulated network API. Includes 360px mobile viewport, signup, session restore, signout, all post modes, stale image rejection, invalid inputs, optimistic rollback, pagination, error recovery, and XSS text rendering |
| Production React build | Passed | Vite compiled the production assets |
| Dependency audit | 0 known vulnerabilities reported | Backend and frontend production dependencies; frontend dev-dependency audit also returned zero |

35 automated scenarios passed. A dependency audit found a critical MongoDB driver advisory; upgraded the driver to 7.10.1-compatible release, reran backend suite and audit, and the audit reported zero vulnerabilities. UI hardening addressed corrupt/malformed session and feed responses and accidental stale image reuse. Backend hardening addressed blocking password hashing, malformed media, abuse limits, and incorrect token handling.

## Reproduce

- Backend: `cd backend && npm ci && npm test`
- Frontend: `cd frontend && npm ci && npm test && npm run build`
- Actual browser: `cd frontend && npx playwright install chromium && npm run test:browser` (optionally set PLAYWRIGHT_CHROMIUM_EXECUTABLE to a compatible locally installed Chromium binary).
- Audit: `npm audit --omit=dev` in each folder.

## Hosted verification — December 19, 2026

- Frontend: [Netlify live](https://sidewalk-social.netlify.app/); production page loaded in Chromium and fetched actual database-backed feed.
- Backend: [Render health](https://sidewalk-social-api.onrender.com/api/health), HTTP 200 and MongoDB ping succeeded. Free Render deployment and separate Atlas M0 cluster. CORS preflight and API response origin verified for Netlify.
- Two synthetic accounts: signup, duplicate account rejection, login, incorrect password rejection, authenticated profile and unauthorized request rejection passed.
- Seven synthetic posts: text-only, image-only, text+image, empty and invalid image rejection, cursor pagination without duplicate records, concurrent idempotent like, unlike, comment attribution and persistence all passed.
- Atlas inspection confirmed exactly two collections, `users` and `posts`. Both synthetic accounts and all seven synthetic posts were removed afterward; a targeted recheck found zero remaining test records. No user data was deleted.
- The local optional MongoDB-specific test runner remained skipped due to local Mongo startup restrictions, but the equivalent workflow was verified against hosted Render + Atlas via HTTPS. Browser component and headless browser suites used simulated HTTP responses; live browser page load and real HTTP smoke checks were performed separately.

No guarantee of bug-free software. Before submission, the candidate should review the UI and source code, make sure it fits the assignment requirements, understand the design decisions, and follow the employer's disclosure requirements. The application is hosted on free infrastructure; Render may take time to wake after inactivity.

## Follow-up regression tests — live feed and credentials

- 10 backend tests passed, 1 isolated MongoDB test skipped; 14 component tests passed; 15 Chromium tests passed (39 total). Vite production build passed.
- Two isolated browser sessions against a shared simulated API automatically synchronized a new post, like/unlike and attributed comment, while preserving loaded older posts. No page reload. Foreground refresh runs every four seconds and on return to the tab.
- Login accepts both email and case-insensitive username, including password-manager autofill. Server tests verify both identifiers, invalid password and unknown username, and malformed identifier rejection. Existing email login request format remains compatible.
- Password visibility toggle verified on signup and login: initially masked, reveals and hides without changing the typed value or submitting the form.

## Final hosted regression — December 19, 2026

Production Netlify deployment 6b26a7535467d74c371a3e0f and Render backend deployment dep-dcjadvc9v7es73cgqtqg were verified against the real Atlas-backed API using two independent headless Chromium browser contexts (no mocked requests). Username login (case-insensitive), email login, signup, and password reveal/hide passed. Across contexts without reload, observed propagation was 2.838s for a new post, 4.335s for like, 3.872s for attributed comment, and 3.834s for unlike. Both temporary QA accounts and the one test post were removed after the test, and targeted queries verified zero remaining synthetic records from this run. Existing application records were not changed by cleanup. Foreground sync is timer-based, not WebSockets; hidden tabs catch up when focused.
