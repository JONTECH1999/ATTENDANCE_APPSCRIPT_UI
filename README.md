# Ascoville Attendance App

Ascoville Attendance is a web app for managing youth membership, attendance,
events, schedules, cleaner assignments, auditing, and reports.

## What it does

- Records attendance by event and schedule, with roster search, bulk workflows,
  attendance history, and follow-up information.
- Manages member profiles, membership categories, committees, and a searchable
  masterlist with Excel export.
- Organizes events, schedules, special events, and officer assignments.
- Tracks cleaner assignments and auditing records.
- Provides dashboards, demographic summaries, statistics, and reports.
- Supports a mobile-friendly Progressive Web App for youth attendance, events,
  cleaners, and officers.

## Architecture

The current documented deployment serves the Vite-built web app as static
assets and uses a Cloudflare Worker API with Cloudflare D1 for records. CSV
exports in `supabase-exports/` can be imported into D1 with the Cloudflare
import script. Firebase Hosting can also serve the frontend while the
Cloudflare Worker continues to provide the API.

The repository also contains earlier or alternate implementations and
migration tooling: Google Apps Script pages and backend (`*.html` and
`Code.gs`), Firebase Functions and Firestore utilities (`functions/` and
`scripts/`), and a Supabase schema and edge functions (`supabase/`).

## Access and privacy

Read access to selected dashboard and roster information is public. Editing is
protected by role passwords for Secretary, Members, Operations, Auditor, and
Admin; the API enforces authorization. Public views limit confidential member
and auditing fields. These are shared role credentials rather than individual
accounts.

The documented Cloudflare setup is data-only: media uploads need a configured
private R2 bucket, and AI-assisted attendance features need an Anthropic API
key. Neither is required for core attendance and member-management features.

## Local development

For the documented Cloudflare setup, install dependencies, build the frontend,
import exported CSV data into local D1, then start the Worker:

```powershell
npm install --prefix web-app
npm install --prefix cloudflare
npm --prefix web-app run build
npm --prefix cloudflare run import:csv -- --local
npm --prefix cloudflare run dev
```

See [web-app/README.md](web-app/README.md) for deployment steps, role-secret
configuration, and data-access details.
