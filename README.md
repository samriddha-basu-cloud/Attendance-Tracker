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

1. Import this repository in Vercel (**Add New → Project**).
2. Framework preset: **Other**. No build command, no output directory.
3. Deploy. The static files are served from the root and `api/attendance.js` becomes `/api/attendance`.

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
| `api/attendance.js` | LMS sign-in and report scraper (Vercel function) |
