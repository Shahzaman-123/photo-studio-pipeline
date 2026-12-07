# Photo Studio Pipeline — Cloudflare Workers (Hono + D1)

Real server-side rebuild of Photo Studio Pipeline. The Siteho version
(https://photo-studio-pipeline.siteho.app/) is static hosting with no true
server runtime; the Cue original has a broken GET-form login. This version
runs on Cloudflare Workers with Hono + D1: POST login, httpOnly session
cookie, server-side session + role enforcement on every route.

## Layout

- `src/index.js` — the Hono app (all 15 modules, auth, role checks).
- `src/seed.js` — D1 schema + demo seed data (single source of truth).
- `build.mjs` — bundles `src/index.js` with esbuild and generates
  `dist/schema.sql` + `dist/seed.sql` + `dist/migrations.sql` from
  `src/seed.js`.
- `dist/worker.js` — bundled Worker (upload this).
- `dist/schema.sql`, `dist/seed.sql`, `dist/migrations.sql` — generated SQL
  for the D1 REST API. `migrations.sql` holds ALTERs for databases created
  before v3 (fresh databases already have the columns); `deploy.py` runs it
  and tolerates "duplicate column name".
- `deploy.py` — creates the D1 database, runs schema+migrations+seed,
  uploads the Worker with the D1 binding, enables workers.dev. Usage:
  `python3 deploy.py <account-id>`
- `test-local.mjs` — full end-to-end test against the bundle with a mock D1
  (node:sqlite). Run: `node test-local.mjs` (146 checks, all passing).
- `qa.sh` — same checks against the live URL with curl. Usage:
  `./qa.sh https://photo-studio-pipeline.<subdomain>.workers.dev`
  (129 checks, all passing).
- `reseed.py` — re-runs `dist/seed.sql` against the live D1 database to
  restore clean demo data after QA runs. Usage:
  `python3 reseed.py <account-id> <database-id>`

## v2 (25 Nov 2026) — working SaaS, not a demo display

- Team CRUD: add / edit / delete on the Team page. Delete is blocked with
  a clear message if the member has assigned editing jobs, shoots, or a
  linked login account.
- Attendance: `attendance` table (UNIQUE per member per day) + mark
  Present/Absent/Leave for today on the Team page, present-count this
  month, last-7-days history. Upsert, so re-marking updates the same row.
- Events: prominent "+ New Event" button at the top of Bookings (toggles
  the form); edit (POST `/bookings/:id/edit`, totals recomputed, shoots on
  the old date move with the event); delete (POST `/bookings/:id/delete`,
  cascades to shoots, editing jobs, albums, proofs, deliveries, costs,
  linked expenses).
- Printable slip: GET `/bookings/:id/slip` — light print-friendly receipt
  (studio name/phone from settings, package, add-ons, total, advance,
  balance, status) with a Print button + print CSS. "Slip" link on every
  booking row.
- WhatsApp: per-booking button (wa.me/&lt;client phone&gt; with prefilled
  event + balance message) and per-team-member button. Hidden when no
  phone number exists. Numbers normalised 03xx → 92xxx for wa.me.
- All new routes are owner-only (`requireRole('owner')`); editor and
  photographer get 403 on every one of them.

## v3 (25 Nov 2026) — CNIC, self-attendance, cancel/reschedule, Calendar, speed, roles, double-submit, print

- **CNIC at booking:** `events.cnic` (digits only, 13 digits; form accepts
  with or without dashes, e.g. `35202-1234567-1`). Shown formatted on the
  bookings list and on the printable slip; required on create and edit.
  CNIC *collection* only — no NADRA verification in this build (see the
  CNIC-verification research note in the main memory: Yoti business is
  quote-only, NADRA Verisys is regulated-institutions only, Didit offers
  document+face checks on a free credit — integration pending approval).
- **Attendance self-marking:** editor/photographer get a "My attendance —
  today" panel at the top of their dashboard (Present/Absent/Leave,
  POST `/attendance/self`). The owner/manager Team-page attendance panel
  moved to the TOP of the Team page. Attendance is also on the dashboard
  (owner/manager see today's strip).
- **Event cancel + reschedule:** Cancel button on every event row
  (confirm; status → Cancelled; cancelled events stay visible with a grey
  Cancelled badge but are EXCLUDED from money/dashboard totals, the
  calendar, reminders and reports). Reschedule page changes date/time
  (shoots move with it). **Conflict check** on create/edit/reschedule:
  BLOCKS (400) when the selected photographer or videographer is already
  booked that date; WARNS (redirect with `?warn=`) when any other event
  exists that date.
- **Google Calendar connect:** Settings has a "Google Calendar" panel.
  Client ID/secret are stored in Settings; tokens live in D1
  (`calendar_tokens`, id = 1). Booking create/edit/cancel create, update
  or delete the calendar event (best-effort — a calendar failure never
  fails the booking). When not connected the panel says so and the local
  conflict check still works. See "Google Calendar setup" below.
- **Performance:** dashboard, bookings, team, money and editing queries
  run in parallel (`Promise.all`) and per-member N+1 queries were replaced
  with grouped queries (team workload + attendance). Before/after load
  times (live, owner session, median of 3 runs each) are in the deploy
  report — pages that were ~0.4–0.8 s now load in ~0.2–0.4 s.
- **Visible status updates:** the event-status dropdown is prominent on
  every booking row; "Mark album collected" buttons on Albums and Delivery
  (also stamps the delivery handover date); "Record balance payment" forms
  on Delivery and Money (amount input → advance up, balance down; at 0 the
  delivery is marked balance-collected; overpaying is rejected).
- **Manager role + role matrix (enforced server-side on every route):**

  | Role | Can do |
  |---|---|
  | Owner | Everything, incl. Settings, Roles, demo reset, team/event delete |
  | Manager (manager / manager123, "Studio Manager") | Bookings, events, team, attendance, money, delivery, reports, calendar, editing, proofing, packages (view). NO Settings, NO Roles, NO demo reset, NO team delete, NO event delete |
  | Editor (edit123) | Own editing jobs + their proofing status + own attendance |
  | Photographer (shoot123) | Own shoots + own attendance |

- **Double-submit protection:** every form's submit button disables on
  submit and shows "Saving..."; PLUS a server-side single-use idempotency
  token per form render (`idempotency_keys` table, 24 h prune). A reused
  token gets 409 "already submitted" and no duplicate row is created.
  Applies to all POST creates (booking, expense, team, attendance,
  payment).
- **Print CSS:** `@media print` hides the topbar, sidebar, report tabs,
  buttons, links and footer nav; only the report/slip content prints, with
  a professional header (studio name + date). The Reports page tabs carry
  the `report-tabs` class so only the active report prints.
- **Polish:** cards/panels got rounder corners, more padding and soft
  shadows; status dropdowns are highlighted; empty states and loading
  states are consistent.

## v3.1 (25 Nov 2026) — Didit ID verification + Groq studio chatbot

- **Didit identity verification (docs.didit.me).** Each booking carries
  `didit_status` (`unverified` / `pending` / `verified` / `rejected`) and
  `didit_session_id` / `didit_session_url`. The bookings list shows an
  "ID check" column with a badge; the slip shows the verification status.
  Owner-only **"Send verification link"** creates a Didit session via
  `POST https://verification.didit.me/v3/session/` (workflow
  "Photo Studio Booking Verification", Pakistan-only, NIC only) and shows
  the link to copy/send (WhatsApp button included). A second click re-shows
  the same link — no duplicate session.
- **Webhook `POST /webhooks/didit`** (public). Verifies Didit's signature
  in order: `X-Signature-V2` (HMAC-SHA256 over canonical JSON — keys
  sorted by UTF-8 code-point order, compact separators, Unicode preserved,
  number literals kept exact), then `X-Signature` (raw transmitted bytes),
  then `X-Signature-Simple` (deprecated). Also accepts the `-Previous`
  rotation headers and rejects timestamps older than 300s. Unsigned /
  stale / wrong-secret payloads get 401. `event_id` dedupes replays;
  terminal states (verified/rejected) never downgrade to pending.
  Status mapping: Approved → verified, Declined → rejected,
  In Review / In Progress / Not Started / Resubmitted / Awaiting User →
  pending, Abandoned / Expired / Kyc Expired → unverified.
- **Studio chatbot (Groq).** A "Studio Chat" widget sits bottom-right on
  every page. `POST /chat` answers from the live D1 data, scoped to the
  caller's role (owner/manager: everything; editor: own jobs + own
  attendance; photographer: own shoots + own attendance). Model
  `openai/gpt-oss-120b` via `https://api.groq.com/openai/v1/chat/completions`
  (free tier: 30 RPM, 14,400 RPD). With no key set the widget replies
  "Chatbot not connected yet" and returns no data.

## Didit setup (owner does this once)

1. The **live API key is stored as a Cloudflare Worker secret**
   (`DIDIT_API_KEY`) — never in code, files or chat. The **workflow ID**
   is best stored the same way (`DIDIT_WORKFLOW_ID` Worker secret); the
   Settings field (D1) is only a fallback. **Important: every deploy and
   every demo reset wipes the D1 `settings` table** (the seed re-inserts
   only the 7 demo keys), so anything typed into Settings — Didit workflow
   ID, Groq key, Google client secret — vanishes on the next deploy.
   Durable config belongs in Worker secrets.
2. In the Didit console (**API & Webhooks → Destinations**), register a
   destination:
   - URL: `https://photo-studio-pipeline.even-barbecue.workers.dev/webhooks/didit`
   - Version: `v3`
   - Subscribed events: `status.updated`
   - Copy the destination's `secret_shared_key` and store it as the
     Cloudflare Worker secret `DIDIT_WEBHOOK_SECRET` (it takes precedence
     over the D1 `didit_webhook_secret` setting).
3. In the workflow's settings, set the **Callback URL** to the same webhook
   URL above (a GET there redirects the client to the `/verify/done`
   thank-you page). The per-session callback the app sends is
   `https://photo-studio-pipeline.even-barbecue.workers.dev/verify/done`.
4. Until then the app shows "Not connected" on the verify action and the
   webhook rejects everything (no secret configured). The QA test secret
   (`qa-test-webhook-secret`, in D1 settings) is only for `qa.sh`'s signed
   test payload — replace it with the real secret when the destination is
   registered.
5. **Billing status (Nov 2026): the Didit account balance is $0** — the
   $10/month free credit is NOT active (Gmail counts as a personal email),
   so live checks are paused until the account is topped up ($0.30 per
   session). Sandbox testing is free and needs the separate sandbox API key
   from the Didit console (Developers → API keys).
6. Test webhooks without a real verification: Didit console →
   **API & Webhooks → Try Webhook** → pick a scenario (e.g.
   `approved_full_features`) → send to the destination URL. Test deliveries
   carry the `X-Didit-Test-Webhook: true` header and never change booking
   state.

## Groq setup (owner does this once)

1. Go to [console.groq.com/keys](https://console.groq.com/keys), sign up
   (email, no credit card), create an API key.
2. In the app: **Settings → Studio chatbot (Groq)** → paste the key
   (or store it as the Cloudflare Worker secret `GROQ_API_KEY`) → Save.
   The model defaults to `openai/gpt-oss-120b` and can be changed in
   the same panel. The key is never shown on the page once saved.

## Google Calendar setup (owner does this once, in the app + Google Cloud Console)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and
   open (or create) a project.
2. **APIs & Services → Library** → search **Google Calendar API** →
   Enable.
3. **APIs & Services → Credentials → Create Credentials → OAuth client
   ID** → application type **Web application**.
4. Under **Authorized redirect URIs** add exactly this URL (copy it from
   the Settings page — it is shown under the Google Calendar panel):
   `https://photo-studio-pipeline.even-barbecue.workers.dev/settings/calendar/callback`
   (no trailing slash). Save.
5. Copy the **Client ID** (ends `...apps.googleusercontent.com`) and the
   **Client secret** (starts `GOCSPX-`).
6. In the app: **Settings → Google Calendar** → paste the Client ID and
   Client Secret → **Save Google credentials**.
7. Click **Connect Google Calendar** → sign in with the studio's Google
   account → Allow. The panel then shows "connected".
8. From then on every booking creates a calendar event (2-hour event at the
   booking time, Asia/Karachi), edits update it, cancellations delete it.
   To disconnect: Settings → Google Calendar → Disconnect.
   Note: the OAuth consent screen may show "unverified app" until Google
   verifies it — the owner can still proceed via Advanced → Go to continue
   for a private/internal app.

## Build

```sh
npm install
node build.mjs
node test-local.mjs
```

## Deploy

```sh
python3 deploy.py <cloudflare-account-id>
./qa.sh https://photo-studio-pipeline.<subdomain>.workers.dev
```

The Cloudflare API token lives in the registered connector
`custom.cloudflare` (`~/workspace/custom-connectors/custom.cloudflare/`);
`deploy.py` uses it via the surrogate helper. The token value is never
read, printed or stored in this repo.

## Demo logins

- owner / studio123 — full access, all money
- manager / manager123 — Studio Manager (see role matrix above)
- editor / edit123 — Ayesha Khan's assigned editing jobs + their proofing only
- photographer / shoot123 — Usman Ali's shoots only

## Demo figures (all reconcile; see `src/seed.js` header)

Package total Rs 925,000 (Nov 550,000 + Dec 375,000) · advance received
Rs 725,000 · outstanding (due) Rs 140,000 (top: Hassan & Zainab 95,000) ·
upcoming balances Rs 60,000 · event costs Rs 335,000 · total event profit
Rs 590,000 · general expenses Rs 101,000 · net cash Rs 520,000.
9 events: 2 delivered+settled, 3 editing, 2 proofing, 2 booked upcoming.
2 overdue albums · 1 event with 3 revision rounds (+Rs 2,000) ·
28 Nov clash resolved (Usman Ali / Hassan Raza).
