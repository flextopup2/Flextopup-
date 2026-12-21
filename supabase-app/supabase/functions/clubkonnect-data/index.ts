import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { getDefaultSupabaseKey } from '../_shared/supabaseKeys.ts';

const NETWORK_CODES: Record<string, string> = {
  MTN: '01',
  GLO: '02',
  '9MOBILE': '03',
  AIRTEL: '04',
};

const CLUBKONNECT_BASE_URL = 'https://www.clubkonnect.com/API';

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[,\s₦]/g, '').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function sellingPriceKobo(costNaira: number): number {
  const sellingNaira = Math.ceil((costNaira + 50) / 50) * 50;
  return Math.round(sellingNaira * 100);
}

function planCostNaira(raw: Record<string, unknown>): number | null {
  for (const key of ['net_cost', 'netcost', 'cost', 'cost_price']) {
    const value = toNumber(raw[key]);
    if (value !== null) return value;
  }

  const walletDebit = toNumber(raw.wallet_debit ?? raw.walletdebit ?? raw.amount ?? raw.price);
  const benefit = toNumber(raw.benefit ?? raw.benefit_after_success ?? raw.benefitaftersuccess);
  if (walletDebit !== null) return benefit !== null ? walletDebit - benefit : walletDebit;
  return null;
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D/g, '');
  if (/^0\d{10}$/.test(digits)) return digits;
  if (/^234\d{10}$/.test(digits)) return `0${digits.slice(3)}`;
  return null;
}

function isProviderSuccess(payload: Record<string, unknown>): boolean {
  const status = String(payload.status ?? '').trim().toUpperCase();
  return status === 'ORDER_RECEIVED' || status === 'ORDER_COMPLETED' || status === '200' || status === 'SUCCESS'
    || payload.success === true;
}

async function fetchNetworkPlans(network: string, clubUserId: string, clubApiKey: string) {
  const networkCode = NETWORK_CODES[network];
  const url = new URL(`${CLUBKONNECT_BASE_URL}/DataBundleBundles.asp`);
  url.searchParams.set('UserID', clubUserId);
  url.searchParams.set('APIKey', clubApiKey);
  url.searchParams.set('MobileNetwork', networkCode);

  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`ClubKonnect plans request failed with HTTP ${response.status}`);
  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload !== 'object') throw new Error('ClubKonnect returned invalid plans data');

  const candidateArrays = [
    (payload as Record<string, unknown>).VAR,
    (payload as Record<string, unknown>).variations,
    (payload as Record<string, unknown>).data,
    (payload as Record<string, unknown>).plans,
  ];
  const rawPlans = candidateArrays.find(Array.isArray) as unknown[] | undefined;
  if (!rawPlans) throw new Error('ClubKonnect plan list was not returned');

  return rawPlans.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const raw = item as Record<string, unknown>;
    const planCode = String(raw.variation_code ?? raw.datacode ?? raw.data_code ?? raw.plan_code ?? raw.code ?? '').trim();
    const name = String(raw.name ?? raw.plan ?? raw.product_name ?? '').trim();
    const costNaira = planCostNaira(raw);
    if (!planCode || !name || costNaira === null || costNaira <= 0) return [];
    return [{
      network,
      planCode,
      name,
      costKobo: Math.round(costNaira * 100),
      sellingPriceKobo: sellingPriceKobo(costNaira),
    }];
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const publishableKey = getDefaultSupabaseKey('SUPABASE_PUBLISHABLE_KEYS');
  const serviceKey = getDefaultSupabaseKey('SUPABASE_SECRET_KEYS');
  const clubUserId = Deno.env.get('CLUBKONNECT_USERID');
  const clubApiKey = Deno.env.get('CLUBKONNECT_APIKEY');
  const authorization = req.headers.get('Authorization');

  if (!supabaseUrl || !publishableKey || !serviceKey || !clubUserId || !clubApiKey) {
    console.error('clubkonnect-data: required configuration is missing');
    return jsonResponse({ error: 'ClubKonnect is not configured.' }, 500);
  }
  if (!authorization) return jsonResponse({ error: 'Sign in to buy data.' }, 401);

  try {
    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return jsonResponse({ error: 'Sign in to buy data.' }, 401);

    let body: { action?: unknown; network?: unknown; planCode?: unknown; phone?: unknown };
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: 'Invalid request.' }, 400);
    }

    if (body.action === 'plans') {
      const requestedNetwork = typeof body.network === 'string' ? body.network.toUpperCase() : '';
      const networks = requestedNetwork ? [requestedNetwork] : Object.keys(NETWORK_CODES);
      const invalidNetwork = networks.find((network) => !NETWORK_CODES[network]);
      if (invalidNetwork) return jsonResponse({ error: 'Unsupported network.' }, 400);

      const plansByNetwork: Record<string, unknown[]> = {};
      for (const network of networks) {
        try {
          const livePlans = await fetchNetworkPlans(network, clubUserId, clubApiKey);
          plansByNetwork[network] = livePlans.map(({ network: planNetwork, planCode, name, sellingPriceKobo }) => ({
            network: planNetwork,
            planCode,
            name,
            sellingPriceKobo,
          }));
        } catch (error) {
          console.error(`clubkonnect-data: could not fetch ${network} plans`, error);
          plansByNetwork[network] = [];
        }
      }
      if (Object.values(plansByNetwork).every((plans) => plans.length === 0)) {
        return jsonResponse({ error: 'ClubKonnect plans could not be loaded. Try again later.' }, 502);
      }
      return jsonResponse({ plans: plansByNetwork });
    }

    if (body.action !== 'buy') return jsonResponse({ error: 'Invalid action.' }, 400);
    const network = typeof body.network === 'string' ? body.network.toUpperCase() : '';
    const planCode = typeof body.planCode === 'string' ? body.planCode.trim() : '';
    const phone = normalizePhone(body.phone);
    if (!NETWORK_CODES[network] || !planCode || !phone) {
      return jsonResponse({ error: 'Choose a valid network and plan, and enter a valid phone number.' }, 400);
    }

    const livePlans = await fetchNetworkPlans(network, clubUserId, clubApiKey);
    const selectedPlan = livePlans.find((plan) => plan.planCode === planCode);
    if (!selectedPlan) return jsonResponse({ error: 'This plan is no longer available. Refresh and choose it again.' }, 409);

    const reference = `ck_${crypto.randomUUID().replaceAll('-', '')}`;
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: purchaseStarted, error: purchaseError } = await admin.rpc('purchase_data_order', {
      p_user_id: user.id,
      p_reference: reference,
      p_network: network,
      p_plan_code: planCode,
      p_plan_name: selectedPlan.name,
      p_phone: phone,
      p_selling_kobo: selectedPlan.sellingPriceKobo,
      p_cost_kobo: selectedPlan.costKobo,
    });
    if (purchaseError) throw purchaseError;
    if (!purchaseStarted) return jsonResponse({ error: 'Insufficient wallet balance.' }, 402);

    const providerUrl = new URL(`${CLUBKONNECT_BASE_URL}/DataBundle.asp`);
    providerUrl.searchParams.set('UserID', clubUserId);
    providerUrl.searchParams.set('APIKey', clubApiKey);
    providerUrl.searchParams.set('MobileNetwork', NETWORK_CODES[network]);
    providerUrl.searchParams.set('DataPlan', planCode);
    providerUrl.searchParams.set('MobileNo', phone);
    providerUrl.searchParams.set('RequestID', reference);

    let providerPayload: Record<string, unknown> = {};
    let providerSucceeded = false;
    try {
      const providerResponse = await fetch(providerUrl, { signal: AbortSignal.timeout(30_000) });
      providerPayload = await providerResponse.json().catch(() => ({ status: 'HTTP_ERROR', msg: 'Invalid provider response' })) as Record<string, unknown>;
      providerSucceeded = providerResponse.ok && isProviderSuccess(providerPayload);
    } catch (error) {
      console.error('clubkonnect-data: provider request failed', error);
    }

    if (!providerSucceeded) {
      const { error: refundError } = await admin.rpc('refund_data_order', { p_user_id: user.id, p_reference: reference });
      if (refundError) console.error('clubkonnect-data: refund failed', refundError);
      return jsonResponse({ error: 'ClubKonnect could not complete the purchase. The wallet amount was refunded.', reference }, 502);
    }

    const providerReference = String(providerPayload.RequestID ?? providerPayload.request_id ?? providerPayload.reference ?? reference);
    const { error: completeError } = await admin.rpc('complete_data_order', {
      p_user_id: user.id,
      p_reference: reference,
      p_provider_reference: providerReference,
      p_provider_response: providerPayload,
    });
    if (completeError) throw completeError;
    return jsonResponse({ success: true, reference, planName: selectedPlan.name });
  } catch (error) {
    console.error('clubkonnect-data:', error);
    return jsonResponse({ error: 'Data purchase failed. If the wallet was debited, contact customer service.' }, 500);
  }
});