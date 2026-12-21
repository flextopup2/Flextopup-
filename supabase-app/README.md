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
   If checkout reports a service-role permission error, also run `supabase/migrations/20261221062000_grant_checkout_service_role.sql` in the SQL Editor.
2. In Supabase Authentication settings, enable Email and Phone auth. Configure email confirmation as desired; for phone accounts, require confirmation and configure an SMS provider. The app accepts Nigerian local phone format (e.g. `08012345678`) and converts it for Supabase.
3. Users can register or sign in with an email address or phone number and a six-digit numeric password. Email registration may require confirming the email; phone registration requires SMS confirmation. Supabase enforces uniqueness for each email address and each phone number, but does not automatically link an individual's separate email and phone accounts.
4. The six-digit password is intentionally short at the user's request and is less secure than a longer password. Use Supabase's rate limits and abuse protections; a longer password is recommended for real payment accounts.
5. To enable passkey (fingerprint/face/PIN) sign-in, open **Authentication → Passkeys** in the Supabase Dashboard and enable it. Set the relying party display name to `FlexTopUp`, relying party ID to `flextopup2.github.io`, and allowed origin to `https://flextopup2.github.io`. The app uses Supabase JS passkey support; passkeys require a supported browser and HTTPS. A user's device determines whether it prompts for fingerprint, face recognition, PIN, or a security key. Passkey support in Supabase JS is currently experimental.
6. Deploy both Edge Functions automatically with `.github/workflows/deploy-supabase-functions.yml`. Add these two GitHub repository secrets under **Settings → Secrets and variables → Actions**:
   - `SUPABASE_ACCESS_TOKEN`: a Supabase personal access token authorized to deploy functions.
   - `SUPABASE_PROJECT_ID`: the project reference, `wdcfwrjqlhkhnolinpjr`.

   The workflow deploys from `supabase-app`, preserving `_shared/cors.ts` and all function source files. It keeps JWT verification enabled for `create-paystack-checkout` and disables it only for `paystack-webhook`, which validates Paystack's signature itself.
7. In Supabase **Edge Function secrets**, set `PAYSTACK_SECRET_KEY`. Supabase automatically provides `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, and `SUPABASE_SECRET_KEYS`; the functions use each key dictionary's `default` key. The legacy `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are deprecated and are no longer used. Do not copy secret keys into GitHub or browser code.
8. In Paystack dashboard, configure the webhook URL as `https://wdcfwrjqlhkhnolinpjr.supabase.co/functions/v1/paystack-webhook`.

9. Run `supabase/migrations/20261221100000_clubkonnect_data_orders.sql` in the Supabase SQL Editor for atomic wallet debit/refund data-purchase functions.
10. In Supabase **Edge Function secrets**, set `CLUBKONNECT_USERID` and `CLUBKONNECT_APIKEY`. The `clubkonnect-data` function uses these secrets only on the server.

The checkout function verifies the caller's Supabase access token itself. The webhook intentionally does not use Supabase JWT verification; it validates Paystack's `x-paystack-signature` HMAC-SHA512 against the raw request body instead.

Checkout failures are logged with a processing stage in the Supabase Edge Function logs. Missing/outdated order schema and permission errors are reported with actionable messages and database codes; other order and Paystack failures return safe guidance without exposing internal database or provider details.

The app calls `create-paystack-checkout` through the configured Supabase client; that function URL is built from the project URL and the client sends the publishable key. It creates the pending order server-side and initializes Paystack Checkout. The browser must not call `paystack-webhook`: Paystack sends that function a server-to-server request signed with `x-paystack-signature`, and the function validates the signature using the server-only Paystack secret. Configure Paystack's webhook URL as `https://wdcfwrjqlhkhnolinpjr.supabase.co/functions/v1/paystack-webhook`. Wallet credits and successful transactions are created only after the signed `charge.success` webhook. A database function uses row locking and unique constraints so retries cannot credit the same order twice. Authenticated users can only read their own profile, wallet, orders, and transactions; the browser has no write policy for payment records or wallet balances.

Signed-in users can open Settings to update their display name or six-digit password, and Customer service for phone, WhatsApp, and email support. The sign-in screen also supports password recovery by email reset link or phone SMS verification; configure the corresponding Supabase email/SMS providers for these flows.

## Deploying the web app

Build with `npm run build`; the GitHub Pages workflow publishes `supabase-app/dist`. The built app is also present at the repository root for branch-based Pages deployments.
