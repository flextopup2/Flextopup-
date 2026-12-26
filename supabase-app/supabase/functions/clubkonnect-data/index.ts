import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const getKey = (name: string): string | undefined => {
  try {
    const k = JSON.parse(Deno.env.get(name) ?? "");
    return typeof k?.default === "string" && k.default ? k.default : undefined;
  } catch { return undefined; }
};
const sellPrice = (name: string, base: number) => {
  const m = name.match(/\b(\d+)\s*MB\b/i);
  if (m) {
    const mb = Number(m[1]);
    if (mb >= 100 && mb < 200) return Math.max(base, 100);
    if (mb >= 200 && mb < 300) return Math.max(base, 200);
  }
  return base + 50;
};
const NETS = ["MTN","GLO","9MOBILE","AIRTEL"];
const SUF: [string, string][] = [[" - 30 days (Direct Data)","~d"],[" - 7 days (Direct Data)","~w"],[" - 30 days (SME Data)","~s"],[" - 1 day (Awoof Data)","~a"],[" - 2 days (Awoof Data)","~2"],[" - 3 days (SME Data)","~3"],[" - 7 days (SME Data)","~7"],[" - 14 days Night Plan (SME Data)","~n"],[" - Monthly (Direct Data)","~M"],[" - Monthly (SME Data)","~S"],[" - Weekly (SME Data)","~W"],[" - 60 days (Direct Data)","~6"],[" - 90 days (Direct Data)","~9"],[" (Direct Data)","~D"],[" (Awoof Data)","~A"],[" (SME Data)","~E"],["Monthly Plan","~m"],["Weekly Plan","~k"],["Daily Plan","~l"]];
const PACKED = [
  "2|500MB~W|297;9|500MB~S|307;4|1GB~W|410;10|1GB~S|563;5|2GB~W|820;11|2GB~S|1117;6|3GB~W|1230;12|3GB~S|1629;13|5GB~S|2511;38|110MB ~l~a|100;39|230MB ~l~a|200;40|500MB ~l~a|350;14|1GB ~l + 1.5mins.~a|500;15|2.5GB ~l~a|750;16|2.5GB 2-Day Plan~2|900;17|3.2GB 2-Day Plan~2|1000;18|500MB ~k~w|500;19|1GB ~k~w|800;41|1.5GB ~k~w|1000;42|3.5GB ~k~w|1500;20|6GB ~k~w|2500;21|11GB Weekly Bundle~w|3500;36|20GB ~k~w|5000;22|2GB+2mins ~m~d|1500;23|2.7GB+2mins ~m~d|2000;24|3.5GB+5mins ~m~d|2500;26|7GB ~m~d|3500;27|10GB+10mins ~m~d|4500;28|12.5GB ~m~d|5500;29|16.5GB+10mins ~m~d|6500;30|20GB ~m~d|7500;31|25GB ~m~d|9000;32|36GB ~m~d|11000;33|75GB ~m~d|18000;34|165GB ~m~d|35000;35|150GB 2-Month Plan~6|40000;37|480GB 3-Month Plan~9|90000",
  "1|200 MB - 14 days~E|94;2|500 MB~7|230;8|1 GB~3|392;9|3 GB~3|1176;10|5 GB~3|1960;11|1 GB~7|409;12|3 GB~7|1228;13|5 GB~7|2046;37|1 GB~n|409;38|3 GB~n|1228;39|5 GB~n|2046;40|10 GB~n|4093;3|1 GB~s|461;4|2 GB~s|922;5|3 GB~s|1383;6|5 GB~s|2306;7|10 GB~s|4612;31|875MB - Weekend Plan [Sun]~A|200;30|2.5GB - Weekend Plan - [Sat & Sun]~A|500;14|125MB~a|100;28|2GB~a|500;15|260MB - 2 day~A|200;29|6GB~w|1500;16|1.5GB - 14 days~D|500;17|2.6GB~d|1000;18|5GB~d|1500;19|6.15GB~d|2000;20|7.5GB~d|2500;21|10GB~d|3000;22|12.5GB~d|4000;23|16GB~d|5000;24|28GB~d|8000;25|38GB~d|10000;26|64GB~d|15000;27|107GB~d|20000;32|165GB~d|30000;33|220GB~d|36000;34|320GB~d|50000;35|380GB~d|60000;36|475GB~d|75000;41|1TB (1000GB) - 365 days~D|150000",
  "1|50 MB~s|25;2|100 MB~s|51;3|300 MB~s|153;4|500 MB~s|246;5|1 GB~s|492;6|2 GB~s|984;7|3 GB~s|1476;8|4 GB~s|1968;9|5 GB~s|2460;10|10 GB~s|4920;11|15 GB~s|7380;12|20 GB~s|9840;13|25 GB~s|12300;14|100MB~a|100;15|180MB - 1 days~A|150;16|250MB - 1 days (Awooof Data)|200;17|450MB~a|350;18|650MB - 3 days~A|500;19|1.75GB~w|1500;20|650MB - 14 days~D|600;21|1.1GB~d|1000;22|1.4GB~d|1200;23|2.44GB~d|2000;24|3.17GB~d|2500;25|3.91GB~d|3000;26|5.10GB~d|4000;27|6.5GB~d|5000;28|16GB~d|12000;29|24.3GB~d|18500;30|26.5GB~d|20000;31|39GB~6|30000;32|78GB~9|60000;33|190GB - 180 days~D|150000",
  "14|1GB~a|499.91;15|1.5GB~2|599.91;16|2GB~2|749.91;17|3GB~2|999.91;18|5GB~2|1499.91;19|500MB~w|499.92;20|1GB~w|799.91;21|1.5GB~w|999.92;22|3.5GB~w|1499.92;23|6GB~w|2499.91;24|10GB~w|2999.91;25|18GB~w|4999.91;26|2GB~d|1499.93;27|3GB~d|1999.91;28|4GB~d|2499.92;29|8GB~d|2999.92;30|10GB~d|3999.91;31|13GB~d|4999.92;32|18GB~d|5999.91;33|25GB~d|7999.91;34|35GB~d|9999.91;35|60GB~d|14999.91;36|100GB~d|19999.91;37|160GB~d|29999.91;38|210GB~d|39999.91;39|300GB~9|49999.91;40|350GB~9|59999.91",
];
const ALIAS: Record<string, string> = { MTN:"MTN", GLO:"GLO", AIRTEL:"AIRTEL", AIRTEL_NG:"AIRTEL", "9MOBILE":"9MOBILE", "9MOBILE ":"9MOBILE", T2MOBILE:"9MOBILE", ETISALAT:"9MOBILE" };
const NCODE: Record<string, string> = { MTN:"01", GLO:"02", "9MOBILE":"03", AIRTEL:"04" };
const DISCOS: Record<string, [string, string]> = {
  "01":["EKEDC","Eko Electric"], "02":["IKEDC","Ikeja Electric"], "03":["AEDC","Abuja Electric"],
  "04":["KEDC","Kano Electric"], "05":["PHEDC","Port Harcourt Electric"], "06":["JEDC","Jos Electric"],
  "07":["IBEDC","Ibadan Electric"], "08":["KAEDC","Kaduna Electric"], "09":["EEDC","Enugu Electric"],
  "10":["BEDC","Benin Electric"], "11":["YEDC","Yola Electric"], "12":["APLE","Aba Electric"],
};
const normNet = (w: string) => ALIAS[w.trim().toUpperCase()] || w.trim().toUpperCase();
const normPhone = (v: unknown): string | null => {
  const d = String(v ?? "").replace(/\D/g, "");
  if (/^0\d{10}$/.test(d)) return d;
  if (/^234\d{10}$/.test(d)) return "0" + d.slice(3);
  return null;
};
const buildPlans = (wanted: string) => {
  const net = normNet(wanted);
  const ni = NETS.indexOf(net);
  if (ni < 0) return [];
  return PACKED[ni].split(";").map((entry) => {
    const [code, s0, p] = entry.split("|");
    let name = s0;
    for (let i = SUF.length - 1; i >= 0; i--) name = name.replaceAll(SUF[i][1], SUF[i][0]);
    const base = Number(p);
    const kobo = Math.round(sellPrice(name, base) * 100);
    return {
      network: net, MOBILE_NETWORK: net, NETWORK: net, NETWORK_ID: NCODE[net] || "01",
      planCode: code, PRODUCT_ID: code, PRODUCT_NAME: name, name, PRODUCT_AMOUNT: base,
      sellingPriceKobo: kobo, priceKobo: kobo, amountKobo: kobo, basePriceKobo: Math.round(base * 100),
    };
  });
};
const isOk = (p: Record<string, unknown> | null) => {
  if (!p) return false;
  const s = String(p.status ?? "").toUpperCase();
  const c = String(p.statuscode ?? "");
  return s.includes("ORDER_RECEIVED") || s.includes("ORDER_COMPLETED") || s.includes("ORDER_PROCESSED") || c === "100" || c === "200";
};
const json = (d: unknown, status = 200) => Response.json(d, { status, headers: cors });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    let body: Record<string, unknown> = {};
    if (req.method === "POST") {
      try { body = (await req.json()) as Record<string, unknown>; } catch { body = {}; }
    }
    const url = new URL(req.url);
    const action = String(body.action ?? url.searchParams.get("action") ?? "plans").toLowerCase();
    const network = normNet(String(body.network ?? body.Network ?? url.searchParams.get("network") ?? url.searchParams.get("Network") ?? "MTN"));

    if (!["buy", "airtime", "verify-electricity", "electricity"].includes(action)) {
      const plans = buildPlans(network);
      return plans.length ? json({ success: true, network, plans: { [network]: plans } }) : json({ success: false, error: `No plans for ${network}` }, 404);
    }

    const sbUrl = Deno.env.get("SUPABASE_URL");
    const pubKey = getKey("SUPABASE_PUBLISHABLE_KEYS");
    const svcKey = getKey("SUPABASE_SECRET_KEYS");
    const userId = Deno.env.get("CLUBKONNECT_USERID");
    const apiKey = Deno.env.get("CLUBKONNECT_APIKEY");
    const auth = req.headers.get("Authorization");
    if (!sbUrl || !pubKey || !svcKey) return json({ success: false, error: "Purchase service is not configured." }, 500);
    if (!auth) return json({ success: false, error: "Your session has expired. Sign in again and retry." }, 401);

    const uc = createClient(sbUrl, pubKey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: { user }, error: authErr } = await uc.auth.getUser();
    if (authErr || !user) return json({ success: false, error: "Sign in is required." }, 401);
    if (!userId || !apiKey) return json({ success: false, error: "ClubKonnect API secrets are not configured on the server." }, 500);

    if (action === "verify-electricity") {
      const dc = String(body.disco ?? "").trim().padStart(2, "0");
      const mt = String(body.meterType ?? "01").trim() === "02" ? "02" : "01";
      const mn = String(body.meterNo ?? "").replace(/\D/g, "");
      if (!DISCOS[dc]) return json({ success: false, error: "Choose a valid electricity provider." }, 400);
      if (mn.length < 6 || mn.length > 20) return json({ success: false, error: "Enter a valid meter number (6 to 20 digits)." }, 400);
      const vUrl = new URL("https://www.nellobytesystems.com/APIVerifyElectricityV1.asp");
      Object.entries({ UserID: userId, APIKey: apiKey, ElectricCompany: dc, MeterNo: mn, MeterType: mt }).forEach(([k, v]) => vUrl.searchParams.set(k, v));
      const res = await fetch(vUrl.toString());
      const p = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const cn = String(p?.customer_name ?? "").trim();
      if (!res.ok || !cn || /INVALID|ERROR|NOT_FOUND/i.test(cn)) return json({ success: false, error: "Could not verify that meter number. Check the provider, meter type, and meter number." }, 400);
      return json({ success: true, customerName: cn, disco: dc, meterType: mt, meterNo: mn });
    }

    const phone = normPhone(body.phone);
    if (!phone) return json({ success: false, error: "Enter a valid 11-digit Nigerian phone number, for example 08012345678." }, 400);

    let ref = "", planCode = "", planName = "", sell = 0, cost = 0, net = network;
    let type: "data" | "airtime" | "electricity" = "data";
    let meterNo = "", meterType = "", customerName = "";
    let apiUrl: URL;

    if (action === "airtime") {
      type = "airtime";
      const code = NCODE[network];
      if (!code) return json({ success: false, error: "Choose a supported network (MTN, GLO, 9MOBILE, or AIRTEL)." }, 400);
      const amt = Number(body.amountNaira ?? body.amount);
      if (!Number.isInteger(amt) || amt < 50 || amt > 50000) return json({ success: false, error: "Enter a whole amount between ₦50 and ₦50,000." }, 400);
      ref = "fta_" + crypto.randomUUID().replaceAll("-", "");
      planCode = "AIRTIME"; planName = "Airtime - ₦" + amt.toLocaleString("en-NG");
      sell = cost = amt * 100;
      apiUrl = new URL("https://www.nellobytesystems.com/APIAirtimeV1.asp");
      Object.entries({ MobileNetwork: code, Amount: String(amt), MobileNumber: phone }).forEach(([k, v]) => apiUrl.searchParams.set(k, v));
    } else if (action === "electricity") {
      type = "electricity";
      const dc = String(body.disco ?? "").trim().padStart(2, "0");
      const disco = DISCOS[dc];
      if (!disco) return json({ success: false, error: "Choose a valid electricity provider." }, 400);
      const mt = String(body.meterType ?? "01").trim() === "02" ? "02" : "01";
      meterType = mt === "02" ? "Postpaid" : "Prepaid";
      meterNo = String(body.meterNo ?? "").replace(/\D/g, "");
      if (meterNo.length < 6 || meterNo.length > 20) return json({ success: false, error: "Enter a valid meter number (6 to 20 digits)." }, 400);
      const amt = Number(body.amountNaira ?? body.amount);
      if (!Number.isInteger(amt) || amt < 1000 || amt > 500000) return json({ success: false, error: "Enter a whole amount between ₦1,000 and ₦500,000." }, 400);
      customerName = String(body.customerName ?? "").trim().slice(0, 120);
      ref = "fte_" + crypto.randomUUID().replaceAll("-", "");
      net = disco[0]; planCode = `ELEC_${dc}_${mt}`; planName = `${meterType} - Meter ${meterNo}`;
      sell = cost = amt * 100;
      apiUrl = new URL("https://www.nellobytesystems.com/APIElectricityV1.asp");
      Object.entries({ ElectricCompany: dc, MeterType: mt, MeterNo: meterNo, Amount: String(amt), PhoneNo: phone }).forEach(([k, v]) => apiUrl.searchParams.set(k, v));
    } else {
      const plan = buildPlans(network).find((p) => p.planCode === String(body.planCode ?? "").trim());
      if (!plan) return json({ success: false, error: "Selected data plan was not found." }, 400);
      ref = "ftd_" + crypto.randomUUID().replaceAll("-", "");
      net = plan.network; planCode = plan.planCode; planName = plan.name; sell = plan.sellingPriceKobo; cost = plan.basePriceKobo;
      apiUrl = new URL("https://www.nellobytesystems.com/APIDatabundleV1.asp");
      Object.entries({ MobileNetwork: plan.NETWORK_ID, DataPlan: plan.planCode, MobileNumber: phone }).forEach(([k, v]) => apiUrl.searchParams.set(k, v));
    }
    apiUrl.searchParams.set("UserID", userId);
    apiUrl.searchParams.set("APIKey", apiKey);
    apiUrl.searchParams.set("RequestID", ref);

    const admin = createClient(sbUrl, svcKey, { auth: { persistSession: false } });
    const { data: debited, error: dErr } = await admin.rpc("purchase_data_order", {
      p_user_id: user.id, p_reference: ref, p_network: net, p_plan_code: planCode,
      p_plan_name: planName, p_phone: phone, p_selling_kobo: sell, p_cost_kobo: cost,
    });
    if (dErr) { console.error("debit failed", dErr); return json({ success: false, error: "Could not process wallet debit." }, 500); }
    if (!debited) return json({ success: false, error: "Insufficient balance" }, 400);

    const getBal = async () => {
      const { data } = await admin.from("wallets").select("balance_kobo").eq("user_id", user.id).maybeSingle();
      return typeof data?.balance_kobo === "number" ? data.balance_kobo : undefined;
    };
    const extra = type === "electricity" ? { meterNo, meterType, customerName } : {};

    let payload: Record<string, unknown> | null = null;
    try {
      const res = await fetch(apiUrl.toString());
      payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !isOk(payload)) {
        const rs = String(payload?.status ?? "").toUpperCase();
        if (rs.includes("INSUFFICIENT_APIBALANCE") || rs.includes("INSUFFICIENT_API_BALANCE")) {
          console.error("provider balance low", { ref, type, rs });
          await admin.from("data_orders").update({ provider_response: payload ?? { status: rs }, updated_at: new Date().toISOString() }).eq("reference", ref).eq("user_id", user.id);
          return json({ success: true, debited: true, status: "pending", type, reference: ref, network: net, planCode, planName, phone, amountKobo: sell, ...extra, balanceKobo: await getBal(), createdAt: new Date().toISOString() });
        }
        await admin.rpc("refund_data_order", { p_user_id: user.id, p_reference: ref });
        console.error("provider rejected", { ref, type, payload });
        return json({ success: false, error: `Could not complete this ${type} purchase right now. Your wallet was refunded.` }, 502);
      }
    } catch (err) {
      console.error("provider fetch failed", err);
      await admin.rpc("refund_data_order", { p_user_id: user.id, p_reference: ref });
      return json({ success: false, error: `Could not reach the ${type} provider. Your wallet was refunded.` }, 502);
    }

    const token = String(payload?.metertoken ?? payload?.token ?? payload?.purchased_code ?? "").trim();
    const provRef = String(payload?.orderid ?? ref);
    const saved = type === "electricity"
      ? { ...(payload ?? {}), customer_name: customerName || String(payload?.customer_name ?? ""), meterno: meterNo, meter_type: meterType, ...(token ? { metertoken: token } : {}) }
      : (payload ?? {});
    await admin.rpc("complete_data_order", { p_user_id: user.id, p_reference: ref, p_provider_reference: provRef, p_provider_response: saved });
    return json({ success: true, debited: true, status: "successful", type, reference: ref, providerReference: provRef, network: net, planCode, planName, phone, amountKobo: sell, ...extra, ...(type === "electricity" ? { token } : {}), balanceKobo: await getBal(), createdAt: new Date().toISOString() });
  } catch (e: unknown) {
    return json({ success: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
