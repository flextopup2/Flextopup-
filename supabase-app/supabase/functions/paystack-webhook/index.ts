import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { getDefaultSupabaseKey } from '../_shared/supabaseKeys.ts';

function equalBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);
  try {
    const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = getDefaultSupabaseKey('SUPABASE_SECRET_KEYS');
    if (!secret || !url || !serviceKey) return jsonResponse({ error: 'Webhook configuration is missing.' }, 500);

    const rawBody = await req.arrayBuffer();
    const signature = req.headers.get('x-paystack-signature') ?? '';
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
    const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBody));
    const expectedHex = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    if (!equalBytes(new TextEncoder().encode(signature.toLowerCase()), new TextEncoder().encode(expectedHex))) {
      return jsonResponse({ error: 'Invalid signature.' }, 401);
    }

    const event = JSON.parse(new TextDecoder().decode(rawBody));
    if (event?.event !== 'charge.success') return jsonResponse({ received: true });
    const data = event.data;
    if (typeof data?.reference !== 'string' || data.status !== 'success' || data.currency !== 'NGN' || !Number.isSafeInteger(data.amount)) {
      return jsonResponse({ error: 'Payment data is invalid.' }, 400);
    }
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const references = [...new Set([data.reference, data.metadata?.order_reference].filter((reference): reference is string => typeof reference === 'string' && reference.length > 0))];
    const { data: orders, error: lookupError } = await admin.from('orders').select('reference,amount_kobo,status').in('reference', references);
    if (lookupError) throw lookupError;
    if (!orders?.length) return jsonResponse({ error: 'Order not found.' }, 404);
    if (orders.length !== 1) return jsonResponse({ error: 'Payment references do not identify one order.' }, 400);
    const order = orders[0];
    if (!Number.isSafeInteger(order.amount_kobo) || data.amount < order.amount_kobo || order.status === 'failed') {
      return jsonResponse({ error: 'Payment does not match pending order.' }, 400);
    }
    const { data: finalized, error } = await admin.rpc('finalize_paystack_order', { p_reference: order.reference });
    if (error) throw error;
    if (!finalized) return jsonResponse({ error: 'Order could not be finalized.' }, 409);
    return jsonResponse({ received: true });
  } catch (error) {
    console.error('paystack-webhook:', error);
    return jsonResponse({ error: 'Webhook processing failed.' }, 500);
  }
});
