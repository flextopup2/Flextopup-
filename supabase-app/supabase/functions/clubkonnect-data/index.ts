const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const MARKUP_NAIRA = 50;

// [Network, ProductCode, Plan Name, WalletDebitNGN] - from ClubKonnect price list
const RAW: [string, string, string, number][] = [
  // MTN
  ["MTN","2","500MB - Weekly (SME Data)",297],["MTN","9","500MB - Monthly (SME Data)",307],["MTN","4","1GB - Weekly (SME Data)",410],["MTN","10","1GB - Monthly (SME Data)",563],["MTN","5","2GB - Weekly (SME Data)",820],["MTN","11","2GB - Monthly (SME Data)",1117],["MTN","6","3GB - Weekly (SME Data)",1230],["MTN","12","3GB - Monthly (SME Data)",1629],["MTN","13","5GB - Monthly (SME Data)",2511],["MTN","38","110MB Daily Plan - 1 day (Awoof Data)",100],["MTN","39","230MB Daily Plan - 1 day (Awoof Data)",200],["MTN","40","500MB Daily Plan - 1 day (Awoof Data)",350],["MTN","14","1GB Daily Plan + 1.5mins. - 1 day (Awoof Data)",500],["MTN","15","2.5GB Daily Plan - 1 day (Awoof Data)",750],["MTN","16","2.5GB 2-Day Plan - 2 days (Awoof Data)",900],["MTN","17","3.2GB 2-Day Plan - 2 days (Awoof Data)",1000],["MTN","18","500MB Weekly Plan - 7 days (Direct Data)",500],["MTN","19","1GB Weekly Plan - 7 days (Direct Data)",800],["MTN","41","1.5GB Weekly Plan - 7 days (Direct Data)",1000],["MTN","42","3.5GB Weekly Plan - 7 days (Direct Data)",1500],["MTN","20","6GB Weekly Plan - 7 days (Direct Data)",2500],["MTN","21","11GB Weekly Bundle - 7 days (Direct Data)",3500],["MTN","36","20GB Weekly Plan - 7 days (Direct Data)",5000],["MTN","22","2GB+2mins Monthly Plan - 30 days (Direct Data)",1500],["MTN","23","2.7GB+2mins Monthly Plan - 30 days (Direct Data)",2000],["MTN","24","3.5GB+5mins Monthly Plan - 30 days (Direct Data)",2500],["MTN","26","7GB Monthly Plan - 30 days (Direct Data)",3500],["MTN","27","10GB+10mins Monthly Plan - 30 days (Direct Data)",4500],["MTN","28","12.5GB Monthly Plan - 30 days (Direct Data)",5500],["MTN","29","16.5GB+10mins Monthly Plan - 30 days (Direct Data)",6500],["MTN","30","20GB Monthly Plan - 30 days (Direct Data)",7500],["MTN","31","25GB Monthly Plan - 30 days (Direct Data)",9000],["MTN","32","36GB Monthly Plan - 30 days (Direct Data)",11000],["MTN","33","75GB Monthly Plan - 30 days (Direct Data)",18000],["MTN","34","165GB Monthly Plan - 30 days (Direct Data)",35000],["MTN","35","150GB 2-Month Plan - 60 days (Direct Data)",40000],["MTN","37","480GB 3-Month Plan - 90 days (Direct Data)",90000],
  // GLO
  ["GLO","1","200 MB - 14 days (SME Data)",94],["GLO","2","500 MB - 7 days (SME Data)",230],["GLO","8","1 GB - 3 days (SME Data)",392],["GLO","9","3 GB - 3 days (SME Data)",1176],["GLO","10","5 GB - 3 days (SME Data)",1960],["GLO","11","1 GB - 7 days (SME Data)",409],["GLO","12","3 GB - 7 days (SME Data)",1228],["GLO","13","5 GB - 7 days (SME Data)",2046],["GLO","37","1 GB - 14 days Night Plan (SME Data)",409],["GLO","38","3 GB - 14 days Night Plan (SME Data)",1228],["GLO","39","5 GB - 14 days Night Plan (SME Data)",2046],["GLO","40","10 GB - 14 days Night Plan (SME Data)",4093],["GLO","3","1 GB - 30 days (SME Data)",461],["GLO","4","2 GB - 30 days (SME Data)",922],["GLO","5","3 GB - 30 days (SME Data)",1383],["GLO","6","5 GB - 30 days (SME Data)",2306],["GLO","7","10 GB - 30 days (SME Data)",4612],["GLO","31","875MB - Weekend Plan [Sun] (Awoof Data)",200],["GLO","30","2.5GB - Weekend Plan - [Sat & Sun] (Awoof Data)",500],["GLO","14","125MB - 1 day (Awoof Data)",100],["GLO","28","2GB - 1 day (Awoof Data)",500],["GLO","15","260MB - 2 day (Awoof Data)",200],["GLO","29","6GB - 7 days (Direct Data)",1500],["GLO","16","1.5GB - 14 days (Direct Data)",500],["GLO","17","2.6GB - 30 days (Direct Data)",1000],["GLO","18","5GB - 30 days (Direct Data)",1500],["GLO","19","6.15GB - 30 days (Direct Data)",2000],["GLO","20","7.5GB - 30 days (Direct Data)",2500],["GLO","21","10GB - 30 days (Direct Data)",3000],["GLO","22","12.5GB - 30 days (Direct Data)",4000],["GLO","23","16GB - 30 days (Direct Data)",5000],["GLO","24","28GB - 30 days (Direct Data)",8000],["GLO","25","38GB - 30 days (Direct Data)",10000],["GLO","26","64GB - 30 days (Direct Data)",15000],["GLO","27","107GB - 30 days (Direct Data)",20000],["GLO","32","165GB - 30 days (Direct Data)",30000],["GLO","33","220GB - 30 days (Direct Data)",36000],["GLO","34","320GB - 30 days (Direct Data)",50000],["GLO","35","380GB - 30 days (Direct Data)",60000],["GLO","36","475GB - 30 days (Direct Data)",75000],["GLO","41","1TB (1000GB) - 365 days (Direct Data)",150000],
  // 9MOBILE (t2mobile in ClubKonnect list)
  ["9MOBILE","1","50 MB - 30 days (SME Data)",25],["9MOBILE","2","100 MB - 30 days (SME Data)",51],["9MOBILE","3","300 MB - 30 days (SME Data)",153],["9MOBILE","4","500 MB - 30 days (SME Data)",246],["9MOBILE","5","1 GB - 30 days (SME Data)",492],["9MOBILE","6","2 GB - 30 days (SME Data)",984],["9MOBILE","7","3 GB - 30 days (SME Data)",1476],["9MOBILE","8","4 GB - 30 days (SME Data)",1968],["9MOBILE","9","5 GB - 30 days (SME Data)",2460],["9MOBILE","10","10 GB - 30 days (SME Data)",4920],["9MOBILE","11","15 GB - 30 days (SME Data)",7380],["9MOBILE","12","20 GB - 30 days (SME Data)",9840],["9MOBILE","13","25 GB - 30 days (SME Data)",12300],["9MOBILE","14","100MB - 1 day (Awoof Data)",100],["9MOBILE","15","180MB - 1 days (Awoof Data)",150],["9MOBILE","16","250MB - 1 days (Awooof Data)",200],["9MOBILE","17","450MB - 1 day (Awoof Data)",350],["9MOBILE","18","650MB - 3 days (Awoof Data)",500],["9MOBILE","19","1.75GB - 7 days (Direct Data)",1500],["9MOBILE","20","650MB - 14 days (Direct Data)",600],["9MOBILE","21","1.1GB - 30 days (Direct Data)",1000],["9MOBILE","22","1.4GB - 30 days (Direct Data)",1200],["9MOBILE","23","2.44GB - 30 days (Direct Data)",2000],["9MOBILE","24","3.17GB - 30 days (Direct Data)",2500],["9MOBILE","25","3.91GB - 30 days (Direct Data)",3000],["9MOBILE","26","5.10GB - 30 days (Direct Data)",4000],["9MOBILE","27","6.5GB - 30 days (Direct Data)",5000],["9MOBILE","28","16GB - 30 days (Direct Data)",12000],["9MOBILE","29","24.3GB - 30 days (Direct Data)",18500],["9MOBILE","30","26.5GB - 30 days (Direct Data)",20000],["9MOBILE","31","39GB - 60 days (Direct Data)",30000],["9MOBILE","32","78GB - 90 days (Direct Data)",60000],["9MOBILE","33","190GB - 180 days (Direct Data)",150000],
  // AIRTEL
  ["AIRTEL","14","1GB - 1 day (Awoof Data)",499.91],["AIRTEL","15","1.5GB - 2 days (Awoof Data)",599.91],["AIRTEL","16","2GB - 2 days (Awoof Data)",749.91],["AIRTEL","17","3GB - 2 days (Awoof Data)",999.91],["AIRTEL","18","5GB - 2 days (Awoof Data)",1499.91],["AIRTEL","19","500MB - 7 days (Direct Data)",499.92],["AIRTEL","20","1GB - 7 days (Direct Data)",799.91],["AIRTEL","21","1.5GB - 7 days (Direct Data)",999.92],["AIRTEL","22","3.5GB - 7 days (Direct Data)",1499.92],["AIRTEL","23","6GB - 7 days (Direct Data)",2499.91],["AIRTEL","24","10GB - 7 days (Direct Data)",2999.91],["AIRTEL","25","18GB - 7 days (Direct Data)",4999.91],["AIRTEL","26","2GB - 30 days (Direct Data)",1499.93],["AIRTEL","27","3GB - 30 days (Direct Data)",1999.91],["AIRTEL","28","4GB - 30 days (Direct Data)",2499.92],["AIRTEL","29","8GB - 30 days (Direct Data)",2999.92],["AIRTEL","30","10GB - 30 days (Direct Data)",3999.91],["AIRTEL","31","13GB - 30 days (Direct Data)",4999.92],["AIRTEL","32","18GB - 30 days (Direct Data)",5999.91],["AIRTEL","33","25GB - 30 days (Direct Data)",7999.91],["AIRTEL","34","35GB - 30 days (Direct Data)",9999.91],["AIRTEL","35","60GB - 30 days (Direct Data)",14999.91],["AIRTEL","36","100GB - 30 days (Direct Data)",19999.91],["AIRTEL","37","160GB - 30 days (Direct Data)",29999.91],["AIRTEL","38","210GB - 30 days (Direct Data)",39999.91],["AIRTEL","39","300GB - 90 days (Direct Data)",49999.91],["AIRTEL","40","350GB - 90 days (Direct Data)",59999.91],
];

const NETWORK_ALIAS: Record<string, string> = {
  MTN: "MTN",
  GLO: "GLO",
  AIRTEL: "AIRTEL",
  AIRTEL_NG: "AIRTEL",
  "9MOBILE": "9MOBILE",
  "9MOBILE ": "9MOBILE",
  T2MOBILE: "9MOBILE",
  ETISALAT: "9MOBILE",
};

function buildPlans(wanted: string) {
  const net = NETWORK_ALIAS[wanted.toUpperCase()] || wanted.toUpperCase();
  return RAW.filter((r) => r[0] === net).map(([n, code, name, base]) => {
    const selling = base + MARKUP_NAIRA;
    return {
      network: n,
      MOBILE_NETWORK: n,
      NETWORK: n,
      NETWORK_ID: n === "MTN" ? "1" : n === "GLO" ? "2" : n === "AIRTEL" ? "3" : "4",
      planCode: code,
      PRODUCT_ID: code,
      PRODUCT_NAME: name,
      name: name,
      PRODUCT_AMOUNT: base,
      sellingPriceKobo: Math.round(selling * 100),
      priceKobo: Math.round(selling * 100),
      amountKobo: Math.round(selling * 100),
      basePriceKobo: Math.round(base * 100),
    };
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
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
    const plans = buildPlans(network);
    if (!plans.length) throw new Error(`No plans for ${network}`);
    return new Response(JSON.stringify({ success: true, network: network.toUpperCase(), plans: { [network.toUpperCase()]: plans } }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ success: false, error: e?.message || String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
