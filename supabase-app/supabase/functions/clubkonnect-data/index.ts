import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { parse as parseCsv } from "https://deno.land/std@0.224.0/csv/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const CLUBKONNECT_BASE_URL = "https://www.clubkonnect.com/API";

const NETWORK_CODES: Record<string, string> = {
  MTN: "01",
  GLO: "02",
  AIRTEL: "03",
  "9MOBILE": "04",
};

const PLANS_PER_NETWORK = 10;

function getDefaultSupabaseKey(): string {
  return (
    Deno.env.get("SUPABASE_SECRET_KEYS") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ||
    ""
  );
}

async function fetchNetworkPlans(network: string, clubUserId: string, clubApiKey: string) {
  const networkCode = NETWORK_CODES[network];
  if (!networkCode) throw new Error(`Unsupported network: ${network}`);

  const url = new URL(`${CLUBKONNECT_BASE_URL}/DataBundleBundles.asp`);
  url.searchParams.set("MobileNetwork", networkCode);
  url.searchParams.set("UserID", clubUserId);
  url.searchParams.set("APIKey", clubApiKey);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json, text/plain, */*" },
      signal: controller.signal,
    });

    const text = await response.text();

    if (!response.ok) {
      throw new Error(`ClubKonnect upstream error: ${response.status} ${text.slice(0, 500)}`);
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`ClubKonnect returned non-JSON: ${text.slice(0, 500)}`);
    }

    const plans = Array.isArray(data) ? data : (data as any)?.plans ?? (data as any)?.data ?? [];
    if (!Array.isArray(plans)) {
      throw new Error(`ClubKonnect unexpected format: ${text.slice(0, 500)}`);
    }

    return { network, plans: plans.slice(0, PLANS_PER_NETWORK) };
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
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE
