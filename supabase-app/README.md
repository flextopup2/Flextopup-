# Supabase web app setup

This folder contains the React + Vite + TypeScript client, also published at the repository root for GitHub Pages.

## Run locally

```sh
cd supabase-app
cp .env.example .env.local
# Set VITE_SUPABASE_PUBLISHABLE_KEY in .env.local
npm install
npm run dev
```

The Supabase URL is configured for the supplied project. The publishable key is intentionally a local environment value and is not committed. Vite only exposes variables prefixed with `VITE_`; never put a Supabase service-role key or a Paystack secret in these variables or browser code.

## Configure Supabase

1. Run `supabase/migrations/202611230001_wallet_payments.sql` in the Supabase SQL Editor.
2. In Supabase Authentication settings, enable Phone auth, require phone confirmations, and configure an SMS provider. The app accepts Nigerian local format (e.g. `08012345678`) and converts it to international format for Supabase.
3. Registration uses a person's phone number as their unique account identifier, their name, and a six-digit numeric password. Supabase prevents a phone number from being registered on multiple Auth accounts. New registrations must confirm the phone by SMS before sign-in.
4. The six-digit password is intentionally short at the user's request and is less secure than a longer password. Use Supabase's rate limits and abuse protections; a longer password is recommended for real payment accounts.
5. Deploy the two Edge Functions from this directory using the Supabase CLI (see commands below). Set secrets before deployment:

```sh
supabase secrets set PAYSTACK_SECRET_KEY=YOUR_PAYSTACK_SECRET
supabase functions deploy create-paystack-checkout --no-verify-jwt=false
supabase functions deploy paystack-webhook --no-verify-jwt
```

The checkout function verifies the caller's Supabase access token itself. The webhook intentionally does not use Supabase JWT verification; it validates Paystack's `x-paystack-signature` HMAC-SHA512 against the raw request body instead.

6. In Paystack dashboard, configure the webhook URL as `https://wdcfwrjqlhkhnolinpjr.supabase.co/functions/v1/paystack-webhook`.
7. Configure secrets in Supabase Edge Functions; Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Never add the service-role key to the frontend.

The app calls `create-paystack-checkout`, which creates the pending order server-side and initializes Paystack Checkout. Wallet credits and successful transactions are created only after the signed `charge.success` webhook. A database function uses row locking and unique constraints so retries cannot credit the same order twice. Authenticated users can only read their own profile, wallet, orders, and transactions; the browser has no write policy for payment records or wallet balances.

## Deploying the web app

Build with `npm run build`; the GitHub Pages workflow publishes `supabase-app/dist`. The built app is also present at the repository root for branch-based Pages deployments.
