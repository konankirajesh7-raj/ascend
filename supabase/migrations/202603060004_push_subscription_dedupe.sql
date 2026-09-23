-- Migration: 004_push_subscription_dedupe
-- Description: One row per (user, endpoint) for web push.
--
-- The API route deduplicated with a SELECT-then-INSERT, which two concurrent
-- subscribe calls both pass, so a single browser could register the same
-- endpoint twice and receive every notification twice. It also made the route's
-- own `.maybeSingle()` lookup fail once duplicates existed, which would have
-- turned every later subscribe into a 500.

-- 1. Collapse existing duplicates, keeping the most recently written row.
DELETE FROM public.push_subscriptions a
USING public.push_subscriptions b
WHERE a.user_id = b.user_id
  AND a.subscription->>'endpoint' = b.subscription->>'endpoint'
  AND (a.updated_at, a.id) < (b.updated_at, b.id);

-- 2. Promote the endpoint out of the JSONB so it can be constrained.
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS endpoint TEXT
  GENERATED ALWAYS AS (subscription->>'endpoint') STORED;

-- 3. Enforce it, so the race cannot recreate the duplicates.
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_endpoint_key
  ON public.push_subscriptions(user_id, endpoint);
