<div align="center">

# Sidewalk

**A place to share, connect, and join the conversation.**

A lightweight, full-stack social feed built with React, Express and MongoDB.

[🚀 Live Demo](https://sidewalk-social.netlify.app/) · [API Health](https://sidewalk-social-api.onrender.com/api/health) · [Test Report](TEST_REPORT.md)

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=20232a)
![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-222222?logo=express)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?logo=mongodb&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-39%20passed-2ea44f)

</div>

---

## Overview

Sidewalk brings the essentials of a social platform into a simple, responsive experience. Visitors can explore the public feed without an account, while registered users can share updates, react to posts and take part in discussions.

The application uses a REST API and persistent MongoDB storage, so conversations and reactions remain available across browser sessions.

## Features

| Feature | What it does |
| --- | --- |
| Public feed | Browse posts without signing in; load older posts through cursor pagination. |
| Authentication | Register with a username and email; sign in using either identifier. |
| Password visibility | Show or hide the password on both signup and login. |
| Create posts | Publish text, an image, or both, with input validation and image preview. |
| Likes | Like or unlike a post, with an optimistic UI and duplicate-like protection. |
| Comments | Add comments attributed to their authors; see counts and conversations. |
| Automatic feed updates | Synchronizes active browser sessions every four seconds and catches up when a tab regains focus. |
| Responsive interface | Designed for desktop and mobile using React and custom CSS. |

> **Try the demo:** Open the live site in two browser windows, sign in with separate test accounts, and create a post or react to it in one window. The other window updates automatically without a manual reload. Please use non-sensitive demo content: posts, images, usernames and comments are public.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, JavaScript, custom CSS |
| Backend | Node.js 22+, Express 5, REST API |
| Database | MongoDB Atlas, MongoDB Node.js driver |
| Authentication | JWT bearer tokens, salted scrypt password hashing |
| Testing | Node.js test runner, Vitest, React Testing Library, Playwright |
| Hosting | Netlify (frontend), Render (API), MongoDB Atlas (database) |

## Architecture

```mermaid
flowchart LR
    A["React frontend<br/>Netlify"] <-->|"HTTPS / JSON"| B["Express REST API<br/>Render"]
    B <-->|"MongoDB driver"| C[("MongoDB Atlas")]
    C --- D["users"]
    C --- E["posts"]
```

The browser handles presentation, form interaction and feed synchronization. Express handles authentication, validation and database operations. MongoDB persists users and their content.

### Database design

Only two collections are required:

| Collection | Purpose |
| --- | --- |
| `users` | Account identity, unique email and case-insensitive username, password hash and salt. |
| `posts` | Author, optional text and image, creation timestamp, embedded likes and comments. |

Images are bounded in size and stored with the post for a compact two-collection design. At larger scale, dedicated object storage for media and separate interaction collections would be worth considering.

### API endpoints

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/health` | Public |
| POST | `/api/auth/signup` | Public |
| POST | `/api/auth/login` | Public |
| GET | `/api/me` | Authenticated |
| GET | `/api/posts?before=<cursor>` | Public |
| POST | `/api/posts` | Authenticated |
| PUT | `/api/posts/:id/like` | Authenticated |
| POST | `/api/posts/:id/comments` | Authenticated |

The feed returns six posts per page and a cursor for the next page. Like requests specify the desired state rather than merely toggling it, allowing retries without creating duplicate likes.

## Getting Started

### Prerequisites

- Node.js 22 or newer and npm
- A local MongoDB instance or an Atlas development database
- Git

### 1. Clone the repository

```bash
git clone https://github.com/gitesh2005/Sidewalk-social.git
cd Sidewalk-social
```

### 2. Configure and start the API

Create `backend/.env` from [backend/.env.example](backend/.env.example). Set your own MongoDB URI and a new random JWT secret of at least 32 characters.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017
MONGODB_DB=sidewalk
JWT_SECRET=replace-with-your-own-random-secret
CLIENT_ORIGIN=http://localhost:5173
PORT=4000
```

```bash
cd backend
npm ci
npm start
```

The API runs at `http://localhost:4000`. Check `/api/health` before starting the frontend.

### 3. Start the frontend

Open a second terminal from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

Open **http://localhost:5173**. The Vite development proxy forwards API requests to the local backend. Keep the API running in the first terminal.

## Security and reliability

- Passwords are salted and hashed using scrypt; plaintext passwords are never stored.
- Four-hour signed JWTs protect account-specific actions; the browser stores the token in session storage.
- Server-side validation, unique account indexes and request rate limits protect the API.
- Helmet and an explicit CORS origin constrain browser access; public feed responses exclude user emails and password data.
- Image format and size validation, a 1,000-character post limit and a 300-character comment limit bound incoming data.
- Atomic MongoDB updates prevent duplicate likes; failed optimistic UI updates roll back.

Never commit `.env` files or expose the MongoDB URI or JWT secret through frontend environment variables.

## Testing

The most recent automated verification completed **39 passing scenarios** with no failures, plus a successful production build.

| Suite | Result |
| --- | ---: |
| Backend HTTP tests | 10 passed |
| React component tests | 14 passed |
| Chromium browser tests | 15 passed |
| Vite production build | Passed |

One optional isolated MongoDB integration test was skipped locally. Database-backed workflows were also verified separately on the deployed Netlify, Render and Atlas environment, including signup, login, text/image posts, pagination, cross-browser synchronization, like/unlike and comment persistence.

### Run tests locally

From the repository root:

```bash
cd backend
npm ci
npm test
```

In a second terminal:

```bash
cd frontend
npm ci
npm test
npx playwright install chromium
npm run test:browser
npm run build
```

For the real MongoDB integration test, set `TEST_MONGODB_URI` and `TEST_MONGODB_DB` to a dedicated, empty test database whose name begins with `sidewalk_test_` before running the backend tests. Never use the production database.

See the [full verification report](TEST_REPORT.md) for test coverage, hosted checks and limitations.

## Deployment

| Service | Configuration |
| --- | --- |
| Frontend | [Netlify configuration](netlify.toml) |
| Backend | [Render blueprint](render.yaml) |
| Database | MongoDB Atlas |

The frontend needs `VITE_API_URL` set to the deployed API origin (no `/api` suffix). The backend needs `MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN` (the exact frontend origin, without a trailing slash) and optional `MONGODB_DB`. Restrict the database user to read/write access on the application database and Atlas network access to the applicable Render outbound ranges.

The demo uses free hosting, so the first API request after inactivity may take longer while Render starts the service.

## Project scope

Sidewalk is an independently branded, demonstration-scale social application. Feed synchronization uses periodic HTTP requests rather than WebSockets. It is not a production moderation system, and larger deployments would need additional media storage, moderation and scaling controls.

---

<div align="center">

[Explore Sidewalk](https://sidewalk-social.netlify.app/) · [View the source](https://github.com/gitesh2005/Sidewalk-social)

</div>
