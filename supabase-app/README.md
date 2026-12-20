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
2. In Supabase Authentication settings, enable Email and Phone auth. Configure email confirmation as desired; for phone accounts, require confirmation and configure an SMS provider. The app accepts Nigerian local phone format (e.g. `08012345678`) and converts it for Supabase.
3. Users can register or sign in with an email address or phone number and a six-digit numeric password. Email registration may require confirming the email; phone registration requires SMS confirmation. Supabase enforces uniqueness for each email address and each phone number, but does not automatically link an individual's separate email and phone accounts.
4. The six-digit password is intentionally short at the user's request and is less secure than a longer password. Use Supabase's rate limits and abuse protections; a longer password is recommended for real payment accounts.
5. To enable passkey (fingerprint/face/PIN) sign-in, open **Authentication → Passkeys** in the Supabase Dashboard and enable it. Set the relying party display name to `FlexTopUp`, relying party ID to `flextopup2.github.io`, and allowed origin to `https://flextopup2.github.io`. The app uses Supabase JS passkey support; passkeys require a supported browser and HTTPS. A user's device determines whether it prompts for fingerprint, face recognition, PIN, or a security key. Passkey support in Supabase JS is currently experimental.
6. Deploy the two Edge Functions from this directory using the Supabase CLI (see commands below). Set secrets before deployment:

```sh
supabase secrets set PAYSTACK_SECRET_KEY=YOUR_PAYSTACK_SECRET
supabase functions deploy create-paystack-checkout --no-verify-jwt=false
supabase functions deploy paystack-webhook --no-verify-jwt
```

The checkout function verifies the caller's Supabase access token itself. The webhook intentionally does not use Supabase JWT verification; it validates Paystack's `x-paystack-signature` HMAC-SHA512 against the raw request body instead.

7. In Paystack dashboard, configure the webhook URL as `https://wdcfwrjqlhkhnolinpjr.supabase.co/functions/v1/paystack-webhook`.
8. Configure secrets in Supabase Edge Functions; Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Never add the service-role key to the frontend.

The app calls `create-paystack-checkout` through the configured Supabase client; that function URL is built from the project URL and the client sends the publishable key. It creates the pending order server-side and initializes Paystack Checkout. The browser must not call `paystack-webhook`: Paystack sends that function a server-to-server request signed with `x-paystack-signature`, and the function validates the signature using the server-only Paystack secret. Configure Paystack's webhook URL as `https://wdcfwrjqlhkhnolinpjr.supabase.co/functions/v1/paystack-webhook`. Wallet credits and successful transactions are created only after the signed `charge.success` webhook. A database function uses row locking and unique constraints so retries cannot credit the same order twice. Authenticated users can only read their own profile, wallet, orders, and transactions; the browser has no write policy for payment records or wallet balances.

Signed-in users can open Settings to update their display name or six-digit password, and Customer service for phone, WhatsApp, and email support. The sign-in screen also supports password recovery by email reset link or phone SMS verification; configure the corresponding Supabase email/SMS providers for these flows.

## Deploying the web app

Build with `npm run build`; the GitHub Pages workflow publishes `supabase-app/dist`. The built app is also present at the repository root for branch-based Pages deployments.
