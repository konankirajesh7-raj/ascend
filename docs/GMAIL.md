# Gmail integration

Gmail is an optional, read-only source of college notices and deadlines. The connection requires server-side Google OAuth configuration; keep all values out of browser code, source control, and client-visible environment variables.

## Server setup

1. In the Google Cloud project for ASCEND, enable the Gmail API and configure the OAuth consent screen for the intended users.
2. Create a web OAuth client. Add the app's callback URL as an authorised redirect URI:
   `https://<your-app-host>/api/integrations/google/callback` (use your local app origin for local development).
3. Set the canonical HTTPS app origin and these server-side environment variables:
   - NEXT_PUBLIC_APP_URL — the app origin used to build the OAuth callback URL.
   - `GOOGLE_CLIENT_ID` — OAuth web client ID.
   - `GOOGLE_CLIENT_SECRET` — OAuth web client secret.
   - `INTEGRATIONS_KEY` — dedicated encryption key used to protect stored integration tokens. Keep it stable and back it up securely; changing it without re-encrypting stored tokens can make existing connections unusable.
4. Restart/redeploy the server after configuration. The Connections page checks for all four required values without exposing their contents and disables Gmail connection when any are missing.

The OAuth flow uses state and PKCE in a secure, HTTP-only cookie and requests `openid`, `email`, and `https://www.googleapis.com/auth/gmail.readonly`. The Gmail scope is read-only: ASCEND does not send, modify, or delete Gmail messages. Never put the client secret or encryption key in a `NEXT_PUBLIC_` variable. The Gmail read-only scope is restricted; Google may require OAuth verification and additional review before broad production distribution.

## What ASCEND reads

- The initial scan is bounded to the preceding 14 days and at most 50 messages per account.
- It considers Primary mail and college-domain messages, including `.ac.in`, `.edu.in`, and an additional college domain configured for that mailbox.
- Promotions, Social, and Spam categories are excluded.
- Later updates are polled from Gmail history (no push webhook), approximately every 10 minutes when scheduled sync is enabled. A user can also request a sync from Connections.
- If Gmail expires its history cursor, recovery intentionally rescans only the recent 14-day window and at most 50 messages; older mail and additional results beyond that cap can be missed.
- ASCEND starts with local filtering and message metadata; AI classification uses sender, subject, and snippet in batches. Only potentially actionable mail is read in full. Supported PDF/image notice attachments may be processed and stored with the notice in private storage.
- Primary messages without college-related subject/snippet context or an allowed college sender domain are excluded before metadata is sent to AI or full content is read. Automatic planning also requires a trusted sender with an aligned Google DMARC pass; other imported notices remain for review.

Per-account filters let a user include or exclude Primary mail and add college domains. The account list shows connection/sync status and the latest sync time. A failed or expired grant may require reconnecting. Sync cadence, initial-scan caps, and supported attachment types are service limits, not a promise that every message will be detected.

## Stored data and privacy

ASCEND stores the connected email address and sync state, plus processed-message metadata (message identifier, sender, subject, date, classification/verdict, and an associated notice identifier when applicable). OAuth refresh tokens are server-side integration secrets and must never be returned by the account-list API or included in an account export. Relevant message content and supported notice attachments may be sent to the AI providers configured by ASCEND to classify or extract notice details. Notice files are kept in private storage rather than exposed as public URLs.

Disconnecting requests revocation at Google and stops future syncs. Disconnect is distinct from deleting an ASCEND account and should not be represented as erasing previously created notices or files. The account export includes mailbox and processed-message metadata but excludes OAuth tokens. Account deletion must revoke the integration as part of the server-side deletion flow.

## Frontend API contract

The Connections UI uses these same-origin routes and expects the account list as `{ "accounts": [...] }`. Each account includes `id`, `email`, `status`, `filter` (`primary: boolean`, `college_domains: string[]`), `last_synced_at`, and optional `last_error`.

- `GET /api/integrations/google/accounts` — list the signed-in user's accounts; never include tokens.
- `PATCH /api/integrations/google/accounts/{id}` — save `{ "filter": { "primary": true, "college_domains": ["college.edu.in"] } }`.
- `POST /api/integrations/google/accounts/{id}/sync` — request a bounded sync.
- `DELETE /api/integrations/google/accounts/{id}` — disconnect and revoke the selected account.
- `GET /api/integrations/google/start` — begin OAuth and redirect to Google.

All routes must authenticate the ASCEND user, scope account access to that user, validate filter input, and return safe user-facing errors without secrets or token values.
