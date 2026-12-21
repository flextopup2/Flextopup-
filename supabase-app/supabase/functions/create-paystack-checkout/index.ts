import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { getDefaultSupabaseKey } from '../_shared/supabaseKeys.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const publishableKey = getDefaultSupabaseKey('SUPABASE_PUBLISHABLE_KEYS');
  const serviceKey = getDefaultSupabaseKey('SUPABASE_SECRET_KEYS');
  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY');
  const authorization = req.headers.get('Authorization');
  if (!supabaseUrl || !publishableKey || !serviceKey || !paystackSecret) {
    console.error('create-paystack-checkout: required Edge Function configuration is missing');
    return Response.json({ error: 'Checkout is not configured. Check Supabase API keys and Paystack function secrets, then contact customer service.' }, { status: 500, headers: corsHeaders });
  }
  if (!authorization) {
    return Response.json({ error: 'Your session has expired. Sign in again and retry.' }, { status: 401, headers: corsHeaders });
  }

  let stage = 'authentication';
  try {
    const userClient = createClient(supabaseUrl, publishableKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return Response.json({ error: 'Sign in is required.' }, { status: 401, headers: corsHeaders });

    stage = 'request';
    let body: { amountKobo?: unknown; email?: unknown };
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: 'Checkout request was invalid. Please try again.' }, { status: 400, headers: corsHeaders });
    }
    const amountKobo = body?.amountKobo;
    const email = String(body?.email ?? user.email ?? '').trim();
    if (typeof amountKobo !== 'number' || !Number.isSafeInteger(amountKobo) || amountKobo < 10000 || amountKobo > 5000000) {
      return Response.json({ error: 'Amount must be between ₦100 and ₦50,000.' }, { status: 400, headers: corsHeaders });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: 'A valid email is required for Paystack.' }, { status: 400, headers: corsHeaders });

    const reference = `ft_${crypto.randomUUID().replaceAll('-', '')}`;
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    stage = 'order';
    const { error: insertError } = await admin.from('orders').insert({ user_id: user.id, reference, amount_kobo: amountKobo, currency: 'NGN', status: 'pending' });
    if (insertError) {
      console.error('create-paystack-checkout: order insert failed', insertError);
      if (insertError.code === 'PGRST205' || insertError.code === '42P01' || insertError.code === 'PGRST204') {
        return Response.json({ error: 'The orders database table is missing or outdated. Apply the Supabase wallet-payments migration, then try again.', code: insertError.code }, { status: 500, headers: corsHeaders });
      }
      if (insertError.code === '42501') {
        return Response.json({ error: 'Supabase denied permission to create the order. Check that the Edge Function service-role key is configured correctly.', code: insertError.code }, { status: 500, headers: corsHeaders });
      }
      return Response.json({ error: `Supabase rejected the order insert. Contact customer service with database code ${insertError.code || 'UNKNOWN'}.`, code: insertError.code || 'UNKNOWN' }, { status: 500, headers: corsHeaders });
    }

    stage = 'paystack';
    const payment = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${paystackSecret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, amount: amountKobo, reference, currency: 'NGN', metadata: { user_id: user.id, order_reference: reference } }),
    });
    const result = await payment.json().catch(() => null);
    const authorizationUrl = result?.data?.authorization_url;
    if (!payment.ok || !result?.status || typeof authorizationUrl !== 'string') {
      const { error: updateError } = await admin.from('orders').update({ status: 'failed' }).eq('reference', reference).eq('user_id', user.id);
      if (updateError) console.error('create-paystack-checkout: could not mark failed order', updateError);
      console.error('create-paystack-checkout: Paystack initialization failed', { status: payment.status });
      return Response.json({ error: 'Paystack could not start checkout. Check your Paystack account and try again.' }, { status: 502, headers: corsHeaders });
    }
    return Response.json({ authorizationUrl, reference }, { headers: corsHeaders });
  } catch (error) {
    console.error('create-paystack-checkout:', { stage, error });
    const response = stage === 'order'
      ? { error: 'Could not save your pending order. Check that the Supabase database migration is applied, then contact customer service.', code: 'ORDER_CREATE_FAILED' }
      : stage === 'paystack'
        ? { error: 'Could not connect to Paystack. Check your Paystack function secret and try again.', code: 'PAYSTACK_CONNECTION_FAILED' }
        : { error: 'Checkout failed while processing your request. Contact customer service with code CHECKOUT_INTERNAL_ERROR.', code: 'CHECKOUT_INTERNAL_ERROR' };
    return Response.json(response, { status: 500, headers: corsHeaders });
  }
});
