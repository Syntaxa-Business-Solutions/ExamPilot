# ExamPilot

A responsive A/L study planner and focus timer built with Next.js, TypeScript, Supabase PostgreSQL, Lucide, Recharts, and Framer Motion. Signed-in accounts store their subjects, tasks, sessions, and preferences in Supabase; the application does not use sample data or fall back to local-only operation.

## Requirements

- Node.js 20.9 or newer.
- A Supabase project with Email authentication enabled.
- The project URL and publishable key (the older anon key is also accepted).

## Local setup

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and set these values:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
```

The publishable key is intended for browser use. Row Level Security protects user data. Never put a Supabase service-role/secret key in a `NEXT_PUBLIC_*` variable or in this application.

If these values are missing, ExamPilot shows a setup screen rather than using mock or local-only data.

## Database and authentication

1. In Supabase, enable **Email** under Authentication providers.
2. Open **SQL Editor** and run the migration in `supabase/migrations/20261201100000_initial_schema.sql`.
3. Under **Authentication → URL Configuration**, set the Site URL to your local origin during development (`http://localhost:3000`) and add your production Vercel URL to the allowed redirect URLs.
4. Start ExamPilot, create an account, and confirm the email if confirmation is enabled for the project.

The migration creates profiles, settings, subjects, tasks, and study sessions; enables RLS; limits records to `auth.uid()`; and adds owner-matched foreign keys. Deleting a subject or task detaches its foreign key from historical sessions while retaining the session snapshots. Session `study_date` values are calculated in `Asia/Colombo`; timestamps are stored as timezone-aware instants.

## Existing browser data

Data saved by the previous localStorage version is not imported into Supabase. It remains in that browser and is not synchronized to the signed-in account.

## Deploy to Vercel

1. Push the project to a Git provider and import it into Vercel; keep the standard Next.js build settings.
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the Vercel **Production**, **Preview**, and **Development** environments as needed.
3. Add the deployed Vercel origin (and any custom domain) to Supabase Auth's Site URL / allowed redirect URLs.
4. Deploy. Vercel runs `npm run build`; TypeScript is checked during the production build.

The publishable key is public by design. Database authorization is enforced by RLS, not by hiding the key. Never configure a service-role key in Vercel's `NEXT_PUBLIC_*` variables.

## Features

- Subject and task management with goals, priorities, filters, and task-linked sessions.
- Timestamp-based focus timer with pause/resume, refresh persistence, early finish, and cancellation.
- Cloud-backed study history and analytics (weekly activity, subject split, weekly trends, goal progress, and study streak heatmap).
- Configurable repeating alarm tones with volume, stop, and five-minute snooze; optional browser notifications.
- Responsive dashboard with light and dark themes, reduced-motion support, and `Asia/Colombo` study-day calculations.

## Scripts

- `npm run dev` — start the development server.
- `npm run lint` — run ESLint.
- `npm run typecheck` — run TypeScript without emitting files.
- `npm run build` — create a production build.
