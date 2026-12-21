import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { parse as parseCsv } from "https://deno.land/std@0.224.0/csv/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const NEW_BASE_URL = "https://api.nellobytesystems.com/v1";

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
};

function getDefaultSupabaseKey(): string {
  return (
    Deno.env.get("SUPABASE_SECRET_KEYS") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ||
    ""
  );
}

async function fetchNetworkPlans(network: string, clubUserId: string, clubApiKey: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`${NEW_BASE_URL}/databundle/plans`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${clubApiKey}`,
        "X-User-ID": clubUserId,
      },
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`ClubKonnect upstream error: ${response.status} ${text.slice(0, 500)}`);
    }
    let data: any;
    try { data = JSON.parse(text); } catch {
      throw new Error(`ClubKonnect returned non-JSON: ${text.slice(0, 500)}`);
    }
    const mobile = data?.MOBILE_NETWORK || data?.mobile_network || {};
    const wanted = network ? network.toUpperCase() : "";
    const wantedId = NETWORK_TO_ID[wanted] || "";
    const plans: any[] = [];
    for (const [key, groups] of Object.entries<any>(mobile)) {
      const arr = Array.isArray(groups) ? groups : [groups];
      for (const g of arr) {
        const netId = String(g?.NETWORK_ID ?? g?.network_id ?? key);
        const netName = ID_TO_NETWORK[netId] || ID_TO_NETWORK[key] || key;
        if (wanted && netName !== wanted && netId !== wantedId) continue;
        const products = g?.PRODUCT || g?.products || [];
        for (const p of products) {
          const amountNaira = Number(p?.PRODUCT_AMOUNT ?? p?.PRODUCT_PRICE ?? p?.amount ?? 0);
          plans.push({
            ...p,
            network: netName,
            MOBILE_NETWORK: netName,
            NETWORK_ID: netId,
            NETWORK: netName,
            planCode: String(p?.PRODUCT_ID ?? p?.planCode ?? p?.id ?? ""),
            name: String(p?.PRODUCT_NAME ?? p?.name ?? ""),
            sellingPriceKobo: Math.round(amountNaira * 100),
            priceKobo: Math.round(amountNaira * 100),
            amountKobo: Math.round(amountNaira * 100),
          });
        }
      }
    }
    return { network, plans };
  } finally {
    clearTimeout(timeout);
  }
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
    if (!clubUserId || !clubApiKey) {
      throw new Error("Missing ClubKonnect credentials in Supabase secrets");
    }
    let network = "";
    try {
      const url = new URL(req.url);
      network = url.searchParams.get("network") || url.searchParams.get("Network") || "";
    } catch {}
    if (!network && req.method === "POST") {
      try {
        const body: any = await req.json();
        network = body?.network || body?.Network || body?.mobileNetwork || "";
      } catch {}
    }
    if (!network) network = "MTN";
    const result = await fetchNetworkPlans(network, clubUserId, clubApiKey);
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
