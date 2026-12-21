import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { parse as parseCsv } from "https://deno.land/std@0.224.0/csv/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const NEW_BASE_URL = "https://api.nellobytesystems.com/v1";

const NETWORK_CODES: Record<string, string> = {
  MTN: "01",
  GLO: "02",
  AIRTEL: "03",
  "9MOBILE": "04",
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
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`ClubKonnect returned non-JSON: ${text.slice(0, 500)}`);
    }

    const mobile = data?.MOBILE_NETWORK || data?.mobile_network || {};
    const wanted = network ? network.toUpperCase() : "";
    const plans: any[] = [];

    for (const [netName, groups] of Object.entries<any>(mobile)) {
      if (wanted && netName.toUpperCase() !== wanted && netName.toUpperCase() !== wanted.replace("9MOBILE", "9MOBILE")) {
        // allow MTN/AIRTEL/GLO/9MOBILE matching, also handle "ETISALAT"
        if (!(wanted === "9MOBILE" && netName.toUpperCase().includes("9MOBILE"))) continue;
      }
      const arr = Array.isArray(groups) ? groups : [groups];
      for (const g of arr) {
        const products = g?.PRODUCT || g?.products || [];
        for (const p of products) {
          plans.push({
            ...p,
            MOBILE_NETWORK: netName,
            NETWORK_ID: g?.NETWORK_ID ?? g?.network_id ?? NETWORK_CODES[netName.toUpperCase()] ?? "",
            NETWORK: netName,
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

    return new Response(JSON.stringify({ success: true, ...result }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ success: false, error: e?.message || String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
