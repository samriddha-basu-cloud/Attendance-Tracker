# SIOM Attendance Tracker

A small web app for SIOM Nashik MBA (Operations Management) students to see, per subject, how many classes they can still miss and how many they must attend to stay eligible for end-semester exams.

## Rules it uses

- Sessions per subject = credits × 10 (3 credits → 30 classes, 2 credits → 20, 1 credit → 10).
- SIU requires a minimum of **75%** attendance per course: 23/30, 15/20, 8/10.
- Credits for every course come from the official SIU programme structures for **2025–2027** and **2026–2028** (see `data.js`).
- Projects, Summer Internship and Health & Wellness have no lecture attendance and are hidden by default.

## Features

- **Sync from LMS**: enter your LMS ID and password; the serverless function `api/attendance.js` signs in to `lms.siom.in`, opens the Student Attendance report and returns its tables. You review the column mapping and subject matches before anything is saved. The password is used for that one request only and is never stored.
- **Paste import**: copy the attendance table from the LMS and paste it in, if you'd rather not sync.
- **Manual tracking**: + Present / + Absent buttons per subject, with undo.
- Electives picker per semester, batch and semester switcher, light/dark mode.
- Everything is kept in your browser's `localStorage`.

## Deploy on Vercel

1. In Vercel: **Add New → Project**, import this repository.
2. Framework preset: **Other**. Leave build command and output directory empty. Deploy.

### Turn on online exemptions (per PRN)

Exemptions are saved online per PRN so students can add, edit and remove them from any device.
This needs a small Redis database (Upstash has a free tier):

1. Open the project in Vercel → **Storage** tab → **Create Database** → pick **Upstash for Redis** (Marketplace) → free plan → connect it to this project.
   This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` to the project's environment variables.
2. Optional but recommended: **Settings → Environment Variables** → add `SESSION_SECRET` with any long random string (32+ characters).
   If you skip it, the Redis token is used to sign sessions.
3. **Redeploy** (Deployments → ⋯ → Redeploy) so the new variables take effect.

Without the database the app still works; exemptions are then kept only on each device.

### Automatic refresh ("Keep me signed in")

- At login (or when fetching), students can tick **Keep me signed in & refresh attendance automatically** (on by default).
- The server then encrypts the PRN + LMS password with AES-256-GCM (key derived from `SESSION_SECRET`, or the Redis token if that isn't set) and returns the ciphertext. The **browser** keeps it; nothing is stored on the server, and the browser alone can't decrypt it.
- The app re-fetches attendance when the site is opened (if the data is over 5 minutes old) and every 10 minutes while it's open, applying the numbers automatically. Column choices and subject matches made under **Review matches** are remembered for these refreshes.
- **Log out** (or *Turn off & delete saved sign-in* in Electives & Info) deletes it. If the LMS rejects the password (e.g. it was changed), auto-refresh stops and asks for the password again. A saved sign-in also expires after 120 days.
- Unticking the box means the password is never stored anywhere; it's typed each time.

### How online exemptions are protected

- A student proves they own a PRN by signing in with their **LMS password**. The server checks it with lms.siom.in and never stores it.
- After that the server issues a signed session (valid 30 days) for that PRN only. Every exemption request must carry it, so one PRN can never read or change another's exemptions.
- Logging out removes the session from that device. Signing in without a password ("Continue Without Fetching") works offline only; anything added that way is uploaded the next time the student signs in with their password.

## Run locally

```bash
npm i -g vercel
vercel dev
```

## Files

| File | What it does |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app (no build step) |
| `data.js` | Courses and credits for both batches |
| `api/attendance.js` | LMS sign-in and report scraper; issues the PRN session (Vercel function) |
| `api/exemptions.js` | Create / read / update / delete a PRN's exemptions (Vercel function) |
| `api/_lib/` | Session signing, the encrypted sign-in vault and the Redis REST client |
