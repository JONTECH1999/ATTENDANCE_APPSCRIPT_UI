# Ascoville Attendance Web App

The web app is served as Cloudflare static assets, with its API and records in
Cloudflare Workers and D1. R2 is optional. The current data-only setup does not
use R2, so photos, audio, video, and media uploads are unavailable. The
Cloudflare setup does not require Firebase, a Firebase service-account key, or
an Anthropic API key.

## Local setup

From the repository root, install dependencies and build the web app:

```powershell
npm install --prefix web-app
npm install --prefix cloudflare
npm --prefix web-app run build
```

Import the CSV files into Wrangler's local D1 database and start the Worker:

```powershell
npm --prefix cloudflare run import:csv -- --local
npm --prefix cloudflare run dev
```

The local site is available at `http://127.0.0.1:8787`. To check the CSV import
without changing a database, use `npm --prefix cloudflare run import:csv -- --dry-run`.
The importer reads `supabase-exports/*_rows.csv`, chooses the newest duplicate
export, preserves exported IDs (or uses the exported primary key), and
upserts the records into D1.

## Cloudflare data-only deployment

1. Create a free Cloudflare account, then from the repository root install the
   Cloudflare dependencies if you have not already:

   ```powershell
   npm install --prefix cloudflare
   ```

2. Log in and create the database:

   ```powershell
   cd cloudflare
   npx wrangler login
   npx wrangler d1 create ascoville-attendance
   ```

3. Copy the D1 `database_id` printed by Wrangler into the `database_id` field
   in the root `wrangler.jsonc` file. Do not leave a local placeholder value
   when deploying. The data-only configuration intentionally has no R2 binding.

4. Preview the export files, then import them into the remote D1 database. The
   remote import applies the D1 migrations automatically.

   ```powershell
   npm run import:csv -- --dry-run
   npm run import:csv -- --remote
   ```

5. Return to the repository root, build the web app, and deploy once to create
   the    Worker. Configure the role secrets before using protected pages or edits;
   public pages can be read without unlocking a role.

   ```powershell
   cd ..
   npm --prefix web-app run build
   npm --prefix cloudflare run deploy
   ```

6. Add the five role passwords as Worker secrets. Wrangler prompts for each
   value; enter them directly in the terminal, never in chat or source files.
   Use strong, unique passwords and share each only with users who need that
   role.

   ```powershell
   npx --prefix cloudflare wrangler secret put ATTENDANCE_SECRETARY_PASSWORD --config wrangler.jsonc
   npx --prefix cloudflare wrangler secret put MEMBERS_PASSWORD --config wrangler.jsonc
   npx --prefix cloudflare wrangler secret put ATTENDANCE_OPERATIONS_PASSWORD --config wrangler.jsonc
   npx --prefix cloudflare wrangler secret put ATTENDANCE_AUDITOR_PASSWORD --config wrangler.jsonc
   npx --prefix cloudflare wrangler secret put ATTENDANCE_ADMIN_PASSWORD --config wrangler.jsonc
   ```

   Wrangler prints the public `workers.dev` URL after the first deployment.
   Refresh that URL after setting the secrets to enable protected pages and
   editing.

### Deploy the web app to `ascoville.web.app`

The Firebase Hosting site can serve the same frontend while the Cloudflare
Worker continues to handle the API and D1 data. The production API base is
configured in `.env.production`. Deploy the Worker (which allows this Firebase
origin), then deploy the frontend to the `ascoville` Hosting site:

```powershell
npm --prefix web-app run build
npm --prefix cloudflare run deploy
firebase deploy --config firebase.json --only hosting --project ascovilleyouthrecords02
```

The Firebase Hosting deployment replaces the files currently served at
`https://ascoville.web.app`; role passwords remain configured as Cloudflare
Worker secrets.

The CSV exports contain records, not the original media files. The current
data-only setup intentionally omits R2, so the app returns no media URLs and
disables media uploads. To enable media later, R2 must be activated and a
private bucket configured. Cloudflare may require billing setup and authorizing
usage charges beyond the free monthly allowance; do not activate it unless you
accept those terms. The AI assistant endpoints also remain unavailable because
no Anthropic key is configured.

## Data access and privacy

Dashboard, Members, Auditing, Cleaners, and Fast Attendance are readable
without a password. Public member lists include only name, member ID, category,
membership status, and committees. Auditing hides each member's planned and
paid share amounts while keeping other audit details and aggregate totals
visible. Public attendance reads include all attendance marks, without private
recording notes. Dashboard attendance cards and follow-up names, member IDs,
missed streaks, and gathering dates are public; contact details and contact-list
copying require Secretary access.

Members edits and attendance marking require the Secretary password; Auditing
edits require Auditor; Cleaners edits require Operations; and all other pages
require Admin. Admin access can perform all role-specific edits. The Worker
enforces these rules for every API request. Public auditing reads do not write
or seed records.

The app does not open an access dialog on startup or refresh. Opening a
protected page or editing prompts for the needed role password. The browser
remembers the authorization token (never the password) for up to 30 days, so a
refresh or reopening the same browser profile does not require another prompt.
Other devices and browser profiles must unlock separately.
Media URLs are also role-gated, and the browser cache is private to the
authorized session. Keep the R2 bucket private; do not enable a public `r2.dev`
bucket URL.

These are shared role passwords, not individual accounts, so actions cannot be
attributed to a specific person. For stronger identity and access management,
put the site behind Cloudflare Access and use individual logins. Cloudflare
free-plan quotas and features can change, so check the current limits before
relying on the service for production.
