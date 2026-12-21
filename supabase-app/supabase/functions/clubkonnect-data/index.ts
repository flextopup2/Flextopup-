import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { parse as parseCsv } from "https://deno.land/std@0.224.0/csv/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const NEW_BASE_URL = "https://api.nellobytesystems.com/v1";
const MARKUP_NAIRA = 50;

const ID_TO_NETWORK: Record<string, string> = {
  "1": "MTN",
  "2": "GLO",
  "3": "AIRTEL",
  "4": "9MOBILE",
  "5": "SMILE",
  "6": "SPECTRANET",
};

const NETWORK_TO_ID: Record<string, string> = {
  MTN: "1",
  GLO: "2",
  AIRTEL: "3",
  "9MOBILE": "4",
  "9MOBILE ": "4",
  ETISALAT: "4",
};

function getDefaultSupabaseKey(): string {
  return (
    Deno.env.get("SUPABASE_SECRET_KEYS") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ||
    ""
  );
}

async function fetchPlansForNetwork(wanted: string, clubUserId: string, clubApiKey: string) {
  const wantedUpper = (wanted || "MTN").toUpperCase();
  const wantedId = NETWORK_TO_ID[wantedUpper] || "1";
  // Ask ClubKonnect for THIS network specifically
  const urls = [
    `${NEW_BASE_URL}/databundle/plans?network=${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans?Network=${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans?mobileNetwork=${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans`,
  ];
  let lastError = "";
  for (const url of urls) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);
      let text = "";
      try {
        const response = await fetch(url, {
          method: "GET",
          headers: { Accept: "application/json", Authorization: `Bearer ${clubApiKey}`, "X-User-ID": clubUserId },
          signal: controller.signal,
        });
        text = await response.text();
        if (!response.ok) { lastError = `${response.status} ${text.slice(0, 200)}`; continue; }
      } finally { clearTimeout(timeout); }
      let data: any;
      try { data = JSON.parse(text); } catch { lastError = "non-JSON"; continue; }
      const mobile = data?.MOBILE_NETWORK || data?.mobile_network || data?.data || data || {};
      const plans: any[] = [];
      const pushPlan = (p: any, netName: string, netId: string) => {
        const amountNaira = Number(p?.PRODUCT_AMOUNT ?? p?.PRODUCT_PRICE ?? p?.amount ?? 0);
        const sellingNaira = amountNaira + MARKUP_NAIRA;
        plans.push({
          ...p,
          network: netName,
          MOBILE_NETWORK: netName,
          NETWORK_ID: netId,
          NETWORK: netName,
          planCode: String(p?.PRODUCT_ID ?? p?.planCode ?? p?.id ?? ""),
          name: String(p?.PRODUCT_NAME ?? p?.name ?? ""),
          sellingPriceKobo: Math.round(sellingNaira * 100),
          priceKobo: Math.round(sellingNaira * 100),
          amountKobo: Math.round(sellingNaira * 100),
          basePriceKobo: Math.round(amountNaira * 100),
        });
      };
      // Case 1: mobile is object grouped by network
      if (mobile && typeof mobile === "object" && !Array.isArray(mobile)) {
        for (const [key, groups] of Object.entries<any>(mobile)) {
          const arr = Array.isArray(groups) ? groups : [groups];
          for (const g of arr) {
            const netId = String(g?.NETWORK_ID ?? g?.network_id ?? key);
            let netName = ID_TO_NETWORK[netId] || ID_TO_NETWORK[key] || key;
            // If ClubKonnect returned only one group and we asked for a specific network,
            // treat that group as the requested network (API filtered it but didn't label it)
            if (Object.keys(mobile).length === 1) netName = wantedUpper;
            const products = g?.PRODUCT || g?.products || g?.PLANS || [];
            for (const p of products) pushPlan(p, netName, netId);
          }
        }
      }
      // Case 2: mobile is flat array of plans
      if (Array.isArray(mobile)) {
        for (const p of mobile) pushPlan(p, wantedUpper, wantedId);
      }
      // Case 3: data itself is array
      if (Array.isArray(data)) {
        for (const p of data) pushPlan(p, wantedUpper, wantedId);
      }
      const wantedPlans = plans.filter((p) => p.network === wantedUpper);
      // If we got plans for the wanted network, return them. If we got plans but none labelled wanted, use all (they were filtered by API)
      if (wantedPlans.length > 0) return { network: wantedUpper, plans: wantedPlans };
      if (plans.length > 0 && urls.indexOf(url) === 0) {
        // First URL (with network param) gave plans - assume they are for wanted network, relabel
        const relabelled = plans.map((p) => ({ ...p, network: wantedUpper, MOBILE_NETWORK: wantedUpper, NETWORK: wantedUpper, NETWORK_ID: wantedId }));
        return { network: wantedUpper, plans: relabelled };
      }
      if (plans.length > 0) return { network: wantedUpper, plans };
    } catch (e: any) {
      lastError = e?.message || String(e);
      continue;
    }
  }
  throw new Error(`ClubKonnect plans not returned for ${wantedUpper}: ${lastError}`);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || getDefaultSupabaseKey();
    const clubUserId = Deno.env.get("CLUBKONNECT_USERID");
    const clubApiKey = Deno.env.get("CLUBKONNECT_APIKEY");
    if (!clubUserId || !clubApiKey) throw new Error("Missing ClubKonnect credentials in Supabase secrets");

    let network = "MTN";
    let action = "plans";
    // Frontend sends POST JSON: { action: 'plans', network: 'GLO' }
    if (req.method === "POST") {
      try {
        const body: any = await req.json();
        if (body?.network) network = String(body.network);
        if (body?.Network) network = String(body.Network);
        if (body?.action) action = String(body.action);
      } catch {}
    }
    try {
      const url = new URL(req.url);
      const q = url.searchParams.get("network") || url.searchParams.get("Network");
      if (q) network = q;
    } catch {}

    // If frontend asks for buy, we still need plans path - buy is handled elsewhere / keep plans only here
    const result = await fetchPlansForNetwork(network, clubUserId, clubApiKey);
    // Return BOTH shapes so frontend always finds it: plans[GLO] + plans[MTN] etc
    return new Response(JSON.stringify({ success: true, network: result.network, plans: { [result.network]: result.plans } }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ success: false, error: e?.message || String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
