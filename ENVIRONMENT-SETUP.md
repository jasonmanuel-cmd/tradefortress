# Trade Fortress Environment Setup

No real credentials are stored in this repository. Copy each service’s `.env.example` to `.env.local` or use the host’s encrypted environment-variable manager. Never paste secrets into source files, screenshots, issues, or chat logs.

## Minimum stack for the master command center

### 1. Database and sign-in (Neon Postgres + Better Auth)

The command center runs on any Postgres; production uses Neon. Sign-in is Better Auth, stored in the same database (`user`, `session`, `account`, `verification` tables). There is no Supabase dependency.

Set:

- `DATABASE_URL`: the pooled Postgres connection string; server-only
- `BETTER_AUTH_SECRET`: a long random string (`openssl rand -base64 32`); server-only. Changing it signs everyone out.
- `BETTER_AUTH_URL` (optional): the public site URL used in sign-in and password-reset links; defaults to `NEXT_PUBLIC_APP_URL`

Then run `npm run db:migrate` and `npm run admin:create` from `apps/command-center` (see section 6).

There is no row-level security: the browser never talks to the database. Every route reads the signed-in user on the server and filters by `client_id`, so before launch verify with two test businesses that neither can read the other's leads, jobs or settings.

### 2. Telnyx

Create a Telnyx account, configure messaging-capable numbers, and complete required messaging registration and consent setup.

Set:

- `TELNYX_API_KEY`
- `TELNYX_DEMO_FROM_NUMBER` in E.164 format
- `TELNYX_PUBLIC_KEY` from the Telnyx webhook-signing configuration
- `LEADSHIELD_SYNC_TOKEN` to a new random server-to-server secret

Point the applicable voice and messaging webhooks to the deployed Trade Fortress endpoints. Test missed-call behavior, delivery status, STOP handling, duplicate webhooks, and retries before connecting a customer number.

SignalWire is an optional alternative for calls, native AI reception, and SMS. See [SignalWire setup](apps/command-center/SIGNALWIRE-SETUP.md) for its signing key, API credentials, number handlers, and AI modes. Existing Telnyx/Twilio numbers can stay on their current webhooks.

### 3. Resend and domain email

Create a Resend account, verify a sending domain, and publish the required DNS records.

Set:

- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL` using the verified domain

Use a monitored reply-to mailbox. Test success, provider rejection, bounce, and missing-configuration paths.

### 4. Stripe

Create one recurring price per plan and interval (three plans × monthly/annual) and configure a webhook endpoint for the deployed app at `/api/webhooks/stripe`.

Set:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_STARTER_ANNUAL`
- `STRIPE_PRICE_OPERATOR`, `STRIPE_PRICE_OPERATOR_ANNUAL`
- `STRIPE_PRICE_TEAM`, `STRIPE_PRICE_TEAM_ANNUAL`
- `STRIPE_PRICE_VOICE` (legacy, optional)

Subscribe the webhook to `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, and `invoice.payment_failed`.

Start in Stripe test mode. Verify checkout, subscription activation, payment failure, cancellation, duplicate webhook delivery, and client-access changes before switching to live keys. Billing is disabled with a clear message when these variables are absent, so the rest of the app can be reviewed first.

### 5. Application URL, email alerts, and cron

Set:

- `NEXT_PUBLIC_APP_URL` — canonical origin (used for metadata, Stripe redirects, emails)
- `NEXT_PUBLIC_SUPPORT_EMAIL` — support address shown in the app
- `NEXT_PUBLIC_TRIAL_DAYS` — trial length, default `14`
- `SIGNUP_NOTIFY_EMAIL` — where new self-serve trial alerts are delivered
- `CRON_SECRET` — random value; Vercel Cron sends it as a bearer token to `/api/cron/trial-expiry`

### 6. Migrations

From `apps/command-center`, run `DATABASE_URL=... npm run db:migrate`. It applies each file in `db/migrations` once, in filename order, and records it in `_schema_migrations`. `0001_init.sql` holds the full schema, including the billing event ledger and the `expire_finished_trials()` function the cron job calls.

Create the first admin login with `DATABASE_URL=... ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run admin:create`. Never write the password into a file: the repository is public.

### 7. Module URLs and health checks

Deploy each enabled service and set its user-facing and server health URLs where applicable:

- `NEXT_PUBLIC_LEAD_ENGINE_URL`
- `NEXT_PUBLIC_GRANT_COMMAND_URL`
- `NEXT_PUBLIC_SMALLCLAIMS_URL` (legacy variable name for Construction Collections)
- `LEAD_ENGINE_HEALTH_URL`
- `CONSTRUCTION_COLLECTIONS_HEALTH_URL`
- `GRANT_COMMAND_HEALTH_URL`

Health URLs must be callable from the command-center host and must not reveal secrets, customer records, or internal stack traces.

## Optional module providers

### COAI Lead Engine

Configure only the AI provider actually used. `AI_PROVIDER` selects the provider; do not enter unnecessary keys.

- `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `PERPLEXITY_API_KEY`
- `GOOGLE_PLACES_API_KEY` for approved location and business discovery
- `CAPSOLVER_API_KEY` and proxy variables only when their use is lawful, necessary, and permitted by the target service
- `APP_PASSWORD` for the service access gate

### Grant Command

- Supabase public URL/anon key and server-only service role
- `ANTHROPIC_API_KEY`

Grant Command is optional. Its copy and workflows must not promise funding or imply government affiliation.

### Construction Collections

- Supabase server credentials
- `OPENAI_API_KEY` and `OPENAI_MODEL` if AI document processing is enabled
- Resend sender credentials
- `PDFSHIFT_API_KEY` if hosted PDF rendering is enabled
- Square webhook signature and notification URL if Square events are enabled
- new random values for `WORKER_SECRET` and `ADMIN_REPLAY_TOKEN`
- alert/webhook URLs and rate-limit/table settings from its `.env.example`

This module organizes construction payment and document workflows. It must not be marketed as a law firm or as legal advice.

## Deployment order

1. Choose the production domain and decide whether `leadshield.live` remains public or redirects to a Trade Fortress domain.
2. Create the Neon database, run `npm run db:migrate`, create the admin login, and create a non-production test tenant.
3. Deploy the command center with `DATABASE_URL` and `BETTER_AUTH_SECRET` set; verify sign-in and tenant isolation.
4. Configure Telnyx in a test flow and validate consent, STOP, retry, and delivery logging.
5. Configure Resend with a verified domain and monitored mailbox.
6. Configure Stripe test mode and verify the full billing lifecycle.
7. Deploy optional modules one at a time and add their health URLs to the orchestrator.
8. Run end-to-end tests with sample tenants before entering real client information.
9. Rotate any credential ever shared in a repository, screenshot, terminal transcript, or chat.
10. Add production monitoring, backups, incident contacts, and a credential-rotation owner.

## Credential handoff still required

The default centralized files (`Documents/Access.txt`, `Access.txt`, `.secrets/keys.txt`, and `.credentials.txt`) were not present during this audit. To wire providers, supply a secure credentials-file path or enter values directly in the hosting provider’s encrypted environment manager. Validate values with small provider-auth checks and report them only in masked form.
