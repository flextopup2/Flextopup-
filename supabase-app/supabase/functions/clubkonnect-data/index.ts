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
  ETISALAT: "4",
};

function getDefaultSupabaseKey(): string {
  return (
    Deno.env.get("SUPABASE_SECRET_KEYS") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ||
    ""
  );
}

function normalizePlans(data: any, wantedUpper: string, wantedId: string) {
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
  if (mobile && typeof mobile === "object" && !Array.isArray(mobile)) {
    for (const [key, groups] of Object.entries<any>(mobile)) {
      const arr = Array.isArray(groups) ? groups : [groups];
      for (const g of arr) {
        const netId = String(g?.NETWORK_ID ?? g?.network_id ?? key);
        const netName = ID_TO_NETWORK[netId] || ID_TO_NETWORK[key] || key;
        const products = g?.PRODUCT || g?.products || g?.PLANS || [];
        // If this group is an array of plans directly
        if (Array.isArray(g) && g.length > 0 && g[0]?.PRODUCT_ID) {
          for (const p of g) pushPlan(p, netName, netId);
          continue;
        }
        for (const p of products) pushPlan(p, netName, netId);
        // If group itself looks like a plan
        if (g?.PRODUCT_ID) pushPlan(g, netName, netId);
      }
    }
  }
  if (Array.isArray(mobile)) {
    for (const p of mobile) pushPlan(p, wantedUpper, wantedId);
  }
  if (Array.isArray(data)) {
    for (const p of data) pushPlan(p, wantedUpper, wantedId);
  }
  return plans;
}

async function fetchPlansForNetwork(wanted: string, clubUserId: string, clubApiKey: string) {
  const wantedUpper = (wanted || "MTN").toUpperCase();
  const wantedId = NETWORK_TO_ID[wantedUpper] || "1";
  const urls = [
    `${NEW_BASE_URL}/databundle/plans/${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans/${wantedUpper}`,
    `${NEW_BASE_URL}/databundle/plans?network_id=${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans?networkId=${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans?Network_ID=${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans?network=${wantedId}`,
    `${NEW_BASE_URL}/databundle/plans?network=${wantedUpper}`,
    `${NEW_BASE_URL}/databundle/plans`,
  ];
  let firstPlans: any[] = [];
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
        if (!response.ok) continue;
      } finally { clearTimeout(timeout); }
      let data: any;
      try { data = JSON.parse(text); } catch { continue; }
      const all = normalizePlans(data, wantedUpper, wantedId);
      if (all.length === 0) continue;
      if (!firstPlans.length) firstPlans = all;
      // Look for plans actually labelled as wanted network
      const wantedPlans = all.filter((p) => String(p.network).toUpperCase() === wantedUpper);
      if (wantedPlans.length > 0) {
        // Make sure they are NOT just MTN plans relabelled - check if first URL gave MTN codes
        // If this URL returned ONLY wanted network, accept it
        const distinctNets = [...new Set(all.map((p) => String(p.network).toUpperCase()))];
        if (distinctNets.length === 1 && distinctNets[0] === wantedUpper) {
          return { network: wantedUpper, plans: wantedPlans, source: url };
        }
        if (wantedUpper === "MTN") return { network: wantedUpper, plans: wantedPlans, source: url };
        // For non-MTN, if we found wanted plans AND they are not identical to MTN first set, accept
        // We check by comparing planCodes - if different from firstPlans, it's real
        const firstCodes = new Set(firstPlans.map((p) => p.planCode));
        const isDifferent = wantedPlans.some((p) => !firstCodes.has(p.planCode));
        if (isDifferent) return { network: wantedUpper, plans: wantedPlans, source: url };
      }
      // If API returned a single group and we are on a URL that specifies network, assume it's for wanted
      // But ONLY if we have tried path-param URLs (first 2) - those are most likely to be real
      if (urls.indexOf(url) < 2) {
        const relabelled = all.map((p) => ({ ...p, network: wantedUpper, MOBILE_NETWORK: wantedUpper, NETWORK: wantedUpper, NETWORK_ID: wantedId }));
        return { network: wantedUpper, plans: relabelled, source: url };
      }
    } catch { continue; }
  }
  if (firstPlans.length > 0) {
    // Last resort - return what we got, but mark it so we know it's fallback
    return { network: wantedUpper, plans: firstPlans, source: "fallback-mtn-only" };
  }
  throw new Error(`ClubKonnect plans not returned for ${wantedUpper}`);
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
    if (req.method === "POST") {
      try {
        const body: any = await req.json();
        if (body?.network) network = String(body.network);
        if (body?.Network) network = String(body.Network);
      } catch {}
    }
    try {
      const url = new URL(req.url);
      const q = url.searchParams.get("network") || url.searchParams.get("Network");
      if (q) network = q;
    } catch {}
    const result = await fetchPlansForNetwork(network, clubUserId, clubApiKey);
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
