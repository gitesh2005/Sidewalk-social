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

## Pending before submission

The optional real-MongoDB integration suite was skipped; local Mongo startup was blocked by this environment, and there is no isolated Atlas connection configured yet. Browser tests used a simulated API, not a live deployed database. The revised source is not yet pushed to a public repo or deployed. Confirm real MongoDB/Atlas persistence, HTTPS API, Render/Netlify CORS and actual live browser workflows before submission. No guarantee of bug-free software; the results above are the verified scope.

In a throwaway isolated Atlas test database, the included backend integration test exercises two accounts, three post modes, feed pagination, idempotent likes, comments, and exactly two collections. Run it only with dedicated TEST_MONGODB_URI, and a fresh TEST_MONGODB_DB named sidewalk_test_... . It refuses a nonempty database, cleans up its test database on completion, and must not use production credentials.
