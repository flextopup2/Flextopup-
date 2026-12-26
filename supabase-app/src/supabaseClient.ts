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

const projectRef = (() => {
  try {
    return new URL(url).hostname.split('.')[0];
  } catch {
    return '';
  }
})();

// Clear any previously saved persistent auth token so closing the app always logs out.
if (typeof window !== 'undefined' && projectRef) {
  try {
    window.localStorage.removeItem(`sb-${projectRef}-auth-token`);
  } catch {
    // Ignore storage access errors
  }
}

export const supabase = createClient(url, publishableKey, {
  auth: {
    persistSession: true,
    storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
