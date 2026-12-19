# Sidewalk

A small community feed with a React frontend, Express API and MongoDB. Guest visitors can browse the public feed. Signed-in users can publish text, photos or both, like/unlike, and comment. Sidewalk is independently branded; it is not affiliated with TaskPlanet.

## Run locally

Prerequisites: Node.js 22+ and MongoDB (local or Atlas).

1. Copy backend/.env.example to backend/.env. Set the Mongo URI and a new random JWT secret of at least 32 characters. Never commit this file. backend defaults to port 4000.
2. In backend, run npm ci, then npm start.
3. In frontend, run npm ci, then npm run dev. Use the localhost URL Vite prints (port 5173). The Vite proxy routes /api to port 4000.
4. Run `npm test` in backend and frontend, and `npm run build` in frontend. For real browser tests: from frontend run `npx playwright install chromium` then `npm run test:browser`. See TEST_REPORT.md for what was verified and what remains.

## Deployment

Use a new repository and include only this source folder, not credentials. Connect the repo to Netlify and Render (free service). render.yaml specifies backend as the Render root; netlify.toml sets the frontend build. Use an isolated Atlas database called sidewalk and give the app's database user only read/write access to it. Restrict network access to the relevant Render outbound ranges. Set MONGODB_URI, JWT_SECRET, CLIENT_ORIGIN (exact Netlify origin, no trailing slash) and optionally MONGODB_DB in Render. Set VITE_API_URL to the Render service origin in Netlify, then rebuild. Backend readiness is /api/health. Do not put database credentials in VITE vars.

## Design decisions

- MongoDB collections: users (unique email and case-insensitive handle, salted scrypt password hash), posts (author username, optional text and image, embedded likes and comments with their authors). Feed never returns email, hashes or salts.
- ObjectId cursor pagination, 6 posts per page. Post images are bounded and embedded in posts to avoid a third collection or object storage; a larger deployment should move media out of MongoDB.
- Likes use an atomic database predicate to avoid duplicate likes. Comments are capped at 200 per post and likes at 2,000. React shows a reversible optimistic like and updates a comment upon server confirmation without reloading.
- While the feed is visible, it synchronizes with the server every four seconds and refreshes on focus. New posts and updated interactions appear without manual reload. Existing accounts can sign in with their email or case-insensitive username; password managers can autofill the same identifier.
- Session bearer token expires after 4 hours and is stored only in the current tab's sessionStorage. Frontend renders user text as text. The API validates length/format, checks photo media headers and applies request limits.
- This is a demo, not a production moderation system. Use demo email addresses and non-sensitive photos only; usernames, posts, photos and comments are public.

## Real MongoDB integration test

Use a dedicated test-only Atlas database/user, never the production database. From backend set TEST_MONGODB_URI and TEST_MONGODB_DB (an empty database starting with sidewalk_test_) in your shell, then run npm test. The integration test refuses a nonempty database and deletes only its own isolated test database after testing. Keep secrets out of source control.

## Before submitting

1. Register two test accounts. Post text only, image only and both. Confirm empty posts are blocked.
2. In the second account, like, unlike and comment. Check counts and confirm guest visitors can see the posts.
3. Create seven posts to test pagination. Verify mobile layout, then verify the hosted flow again.
4. Explain the two collections, image trade-off, idempotent like request, API auth and feed cursor in your own words. Review all code and follow the employer's disclosure rules for assistance.
