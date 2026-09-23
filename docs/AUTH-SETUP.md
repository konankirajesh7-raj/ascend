# Auth setup

Everything here is configured in a provider dashboard, not in this repository.
The app degrades gracefully when a piece is missing, so you can work through
this list in any order.

## 1. Email / password

Supabase dashboard → **Authentication → Providers → Email**.

- Enable the provider.
- **Enable "Confirm email" for production.** With it off, anyone can sign up as
  any address.
- Under **Authentication → URL Configuration**, set:
  - **Site URL** — your production origin, matching `NEXT_PUBLIC_APP_URL`.
  - **Redirect URLs** — add every origin you sign in from:
    ```
    http://localhost:3000/auth/callback
    https://<your-domain>/auth/callback
    https://<your-vercel-preview>.vercel.app/auth/callback
    ```
  A redirect URL that is not on this list fails with `redirect_to not allowed`.

Email templates (welcome / confirm / reset) are under **Authentication → Email
Templates**.

## 2. Google OAuth

1. [Google Cloud Console](https://console.cloud.google.com/) → create a project.
2. **APIs & Services → OAuth consent screen** — External, fill in the app name,
   support email and developer contact. Add the `email` and `profile` scopes.
   While the app is in *Testing*, only listed test users can sign in.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID** →
   *Web application*.
   - **Authorised JavaScript origins:** your app origins.
   - **Authorised redirect URI:** exactly
     `https://<project-ref>.supabase.co/auth/v1/callback`
     — Supabase's callback, *not* this app's `/auth/callback`.
4. Copy the client ID and secret into Supabase dashboard → **Authentication →
   Providers → Google**, and enable it.

For local Supabase only, the same pair can go in `.env.local` as
`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` / `_SECRET`; the CLI reads those.
Production always reads the dashboard values.

## 3. Cloudflare Turnstile (CAPTCHA after 3 failed logins)

Optional. Leave the keys blank and the challenge never appears — the rate limit
in [RATE-LIMITING.md](./RATE-LIMITING.md) still applies.

1. Cloudflare dashboard → **Turnstile → Add site**. Add your domains plus
   `localhost` for development.
2. Put the keys in the environment:
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` — renders the widget.
   - `TURNSTILE_SECRET_KEY` — verifies the token server-side.

   **Both are required for the check to run.** With only the site key set, a
   widget appears but nothing verifies it, which is worse than no widget.
3. `challenges.cloudflare.com` is already allowed in the `script-src` and
   `frame-src` CSP directives in `next.config.ts`.

### Forwarding the token to Supabase

`SUPABASE_AUTH_CAPTCHA_ENABLED=true` additionally sends the Turnstile token to
Supabase's own auth endpoint. **Only set it after** enabling captcha in Supabase
(dashboard → Authentication → Settings → Enable Captcha protection, provider
Turnstile, same secret). Setting it while Supabase captcha is off makes every
login fail. Left unset, verification happens in this app only, which is enough.

## 4. Supabase auth rate limits

Dashboard → **Authentication → Rate Limits**. These are separate from this app's
limiter and protect the Supabase endpoints directly. The email-sending limit is
the one that usually bites first on a free project.

## What the code does with all this

- `src/app/(auth)/api/auth/{login,signup,reset}/route.ts` — server-side auth
  endpoints, rate limited per IP, with Turnstile verification once the failure
  threshold is reached.
- `src/lib/supabase/middleware.ts` — refreshes the session on every request and
  **copies the refreshed cookies onto redirect responses**. Dropping them there
  was causing a login loop with refresh-token rotation enabled.
- `src/app/(auth)/auth/callback/route.ts` — exchanges the OAuth code, then
  routes a brand-new account to `/onboarding` instead of `/dashboard`, honouring
  an explicit `?next=` deep link when one is present and safe.
- `src/proxy.ts` — enforces the same onboarding rule on every later request.
