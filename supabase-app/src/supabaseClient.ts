import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://wdcfwrjqlhkhnolinpjr.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_0CakiTTCFExDNN16vH-eBw_LNSRODPc';

const rawEnvUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const rawEnvKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

const isPlaceholder = (value: string | undefined) =>
  !value || /^replace_with_/i.test(value) || /^your_/i.test(value);

const url = !isPlaceholder(rawEnvUrl) && rawEnvUrl!.startsWith('https://')
  ? rawEnvUrl!
  : DEFAULT_SUPABASE_URL;
const publishableKey = !isPlaceholder(rawEnvKey)
  ? rawEnvKey!
  : DEFAULT_SUPABASE_PUBLISHABLE_KEY;

if (!url || !publishableKey) {
  throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in supabase-app/.env.local.');
}

export const supabase = createClient(url, publishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
