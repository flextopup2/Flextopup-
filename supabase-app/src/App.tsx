import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';
import './pages.css';

type Order = {
  id: string;
  reference: string;
  amount_kobo: number;
  status: string;
  created_at: string;
  network?: string;
  plan_name?: string;
  phone?: string;
  type?: 'wallet' | 'data' | 'airtime' | 'electricity' | 'transfer';
  direction?: 'sent' | 'received';
  counterparty?: string;
  contact?: string;
  note?: string;
  meter_no?: string;
  meter_type?: string;
  token?: string;
  customer_name?: string;
  synced?: boolean;
};
type DataOrderRow = {
  id: string;
  reference: string;
  network: string;
  plan_code?: string;
  plan_name: string;
  phone: string;
  selling_kobo: number;
  status: string;
  provider_response?: Record<string, unknown> | null;
  created_at: string;
};
type TransferRow = {
  id: string;
  reference: string;
  sender_id: string;
  recipient_id: string;
  sender_name?: string | null;
  recipient_name?: string | null;
  recipient_contact?: string | null;
  amount_kobo: number;
  note?: string | null;
  status: string;
  created_at: string;
};
type Wallet = { balance_kobo: number };
type UserPasskey = { id: string; friendly_name?: string; created_at: string; last_used_at?: string };
type AppPage = 'home' | 'data' | 'airtime' | 'bills' | 'transfer' | 'settings' | 'support';
type DataPlan = { network: string; planCode: string; name: string; sellingPriceKobo: number };
type RecoveryStep = 'none' | 'email-sent' | 'phone-code' | 'new-password';
type RememberedUser = {
  method: 'email' | 'phone';
  email?: string;
  phone?: string;
  displayName?: string;
};
const ELECTRICITY_DISCOS = [
  { code: '01', short: 'EKEDC', name: 'Eko Electric (EKEDC)' },
  { code: '02', short: 'IKEDC', name: 'Ikeja Electric (IKEDC)' },
  { code: '03', short: 'AEDC', name: 'Abuja Electric (AEDC)' },
  { code: '04', short: 'KEDC', name: 'Kano Electric (KEDC)' },
  { code: '05', short: 'PHEDC', name: 'Port Harcourt Electric (PHEDC)' },
  { code: '06', short: 'JEDC', name: 'Jos Electric (JEDC)' },
  { code: '07', short: 'IBEDC', name: 'Ibadan Electric (IBEDC)' },
  { code: '08', short: 'KAEDC', name: 'Kaduna Electric (KAEDC)' },
  { code: '09', short: 'EEDC', name: 'Enugu Electric (EEDC)' },
  { code: '10', short: 'BEDC', name: 'Benin Electric (BEDC)' },
  { code: '11', short: 'YEDC', name: 'Yola Electric (YEDC)' },
  { code: '12', short: 'APLE', name: 'Aba Electric (APLE)' },
] as const;
const getDiscoName = (shortOrCode?: string) => ELECTRICITY_DISCOS.find(d => d.short === shortOrCode || d.code === shortOrCode)?.name ?? shortOrCode ?? '';
const naira = (kobo: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(kobo / 100);
const walletStorageKey = (userId: string) => `flextopup_wallet_${userId}`;
const dataOrdersStorageKey = (userId: string) => `flextopup_data_orders_${userId}`;
const readNotifsStorageKey = (userId: string) => `flextopup_read_notifs_${userId}`;
const rememberedUserStorageKey = 'flextopup_remembered_user';
function readRememberedUser(): RememberedUser | null {
  try {
    const raw = window.localStorage.getItem(rememberedUserStorageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RememberedUser> | null;
    if (!parsed || (parsed.method !== 'email' && parsed.method !== 'phone')) return null;
    const email = typeof parsed.email === 'string' && parsed.email.trim() ? parsed.email.trim() : undefined;
    const phone = typeof parsed.phone === 'string' && parsed.phone.trim() ? parsed.phone.trim() : undefined;
    const displayName = typeof parsed.displayName === 'string' && parsed.displayName.trim() ? parsed.displayName.trim() : undefined;
    if (parsed.method === 'email' && !email) return null;
    if (parsed.method === 'phone' && !phone) return null;
    return { method: parsed.method, email, phone, displayName };
  } catch {
    return null;
  }
}
function writeRememberedUser(user: RememberedUser) {
  try {
    window.localStorage.setItem(rememberedUserStorageKey, JSON.stringify({
      method: user.method,
      email: user.email,
      phone: user.phone,
      displayName: user.displayName,
    }));
  } catch {
    // Ignore storage write errors
  }
}
function clearRememberedUser() {
  try {
    window.localStorage.removeItem(rememberedUserStorageKey);
  } catch {
    // Ignore storage remove errors
  }
}
const notificationKey = (order: Order) => `${order.reference}:${order.status}`;
function readStoredReadNotifs(userId: string): string[] {
  try {
    const raw = window.localStorage.getItem(readNotifsStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}
function writeStoredReadNotifs(userId: string, keys: string[]) {
  try {
    window.localStorage.setItem(readNotifsStorageKey(userId), JSON.stringify(keys.slice(-200)));
  } catch {
    // Ignore storage write errors
  }
}
function describeOrderNotification(order: Order) {
  const isTransfer = order.type === 'transfer' || order.reference.startsWith('ftx_');
  const isElectricity = !isTransfer && (order.type === 'electricity' || /^(Prepaid|Postpaid)\s*-\s*Meter/i.test(order.plan_name ?? ''));
  const isAirtime = !isTransfer && !isElectricity && (order.type === 'airtime' || /^Airtime\b/i.test(order.plan_name ?? ''));
  const isData = !isTransfer && !isElectricity && !isAirtime && (order.type === 'data' || Boolean(order.plan_name || order.network));
  const status = order.status === 'refunded' ? 'refunded' : order.status;
  const badgeClass = status === 'refunded' ? 'failed' : status;
  const icon = isTransfer && order.direction === 'received'
    ? '↓'
    : isTransfer
      ? '↑'
      : status === 'successful'
        ? '✓'
        : status === 'pending'
          ? '…'
          : status === 'refunded'
            ? '↩'
            : '×';
  let title = 'Order update';
  if (isTransfer) {
    title = order.direction === 'received' ? 'Transfer received' : 'Transfer sent';
  } else if (status === 'refunded') {
    title = isElectricity ? 'Electricity bill refunded' : isAirtime ? 'Airtime order refunded' : isData ? 'Data order refunded' : 'Refund received';
  } else if (status === 'successful') {
    title = isElectricity ? 'Electricity bill paid' : isAirtime ? 'Airtime purchase successful' : isData ? 'Data purchase successful' : 'Wallet funded';
  } else if (status === 'pending') {
    title = isElectricity ? 'Electricity bill pending' : isAirtime ? 'Airtime order pending' : isData ? 'Data order pending' : 'Wallet funding pending';
  } else {
    title = isElectricity ? 'Electricity bill failed' : isAirtime ? 'Airtime purchase failed' : isData ? 'Data purchase failed' : 'Wallet funding failed';
  }
  const parts = [naira(order.amount_kobo)];
  if (isTransfer) {
    if (order.counterparty) parts.push(order.direction === 'received' ? `From ${order.counterparty}` : `To ${order.counterparty}`);
    if (order.note) parts.push(order.note);
  } else if (isElectricity) {
    if (order.network) parts.push(order.network);
    if (order.meter_no) parts.push(`Meter ${order.meter_no}`);
    if (status === 'successful' && order.token) parts.push('Token ready');
  } else if (isAirtime) {
    if (order.network) parts.push(order.network);
    if (order.phone) parts.push(order.phone);
  } else if (isData) {
    if (order.network) parts.push(order.network);
    if (order.phone) parts.push(order.phone);
  } else if (status === 'successful') {
    parts.push('Added to your wallet');
  }
  return { title, detail: parts.join(' · '), badgeClass, icon };
}
const getBrowserNotifPermission = (): NotificationPermission | 'unsupported' => {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return window.Notification.permission;
};
const pickString = (...values: unknown[]): string => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return '';
};
function readStoredWallet(userId: string): Wallet | null {
  try {
    const raw = window.localStorage.getItem(walletStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { balance_kobo?: unknown } | null;
    if (typeof parsed?.balance_kobo === 'number' && Number.isFinite(parsed.balance_kobo) && parsed.balance_kobo >= 0) {
      return { balance_kobo: Math.round(parsed.balance_kobo) };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}
function writeStoredWallet(userId: string, wallet: Wallet) {
  try {
    window.localStorage.setItem(walletStorageKey(userId), JSON.stringify({ balance_kobo: Math.max(0, Math.round(wallet.balance_kobo)) }));
  } catch {
    // Ignore storage write errors
  }
}
function readStoredDataOrders(userId: string): Order[] {
  try {
    const raw = window.localStorage.getItem(dataOrdersStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Order => (
      typeof item === 'object' &&
      item !== null &&
      typeof item.reference === 'string' &&
      item.reference.length > 0 &&
      typeof item.amount_kobo === 'number' &&
      Number.isFinite(item.amount_kobo) &&
      typeof item.created_at === 'string'
    ));
  } catch {
    return [];
  }
}
function writeStoredDataOrders(userId: string, orders: Order[]) {
  try {
    window.localStorage.setItem(dataOrdersStorageKey(userId), JSON.stringify(orders));
  } catch {
    // Ignore storage write errors
  }
}
function mergeOrders(...lists: Order[][]): Order[] {
  const byReference = new Map<string, Order>();
  for (const list of lists) {
    for (const order of list) {
      if (!order.reference) continue;
      const existing = byReference.get(order.reference);
      if (!existing) {
        byReference.set(order.reference, order);
      } else {
        byReference.set(order.reference, {
          ...existing,
          ...order,
          network: pickString(order.network, existing.network) || undefined,
          plan_name: pickString(order.plan_name, existing.plan_name) || undefined,
          phone: pickString(order.phone, existing.phone) || undefined,
          direction: order.direction ?? existing.direction,
          counterparty: pickString(order.counterparty, existing.counterparty) || undefined,
          contact: pickString(order.contact, existing.contact) || undefined,
          note: pickString(order.note, existing.note) || undefined,
          meter_no: pickString(order.meter_no, existing.meter_no) || undefined,
          meter_type: pickString(order.meter_type, existing.meter_type) || undefined,
          token: pickString(order.token, existing.token) || undefined,
          customer_name: pickString(order.customer_name, existing.customer_name) || undefined,
          type: order.type ?? existing.type,
          synced: existing.synced || order.synced,
        });
      }
    }
  }
  return Array.from(byReference.values())
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 50);
}
async function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null && 'context' in error && error.context instanceof Response) {
    const body = await error.context.clone().json().catch(() => null) as { error?: unknown } | null;
    if (typeof body?.error === 'string') return body.error;
  }
  return error instanceof Error ? error.message : fallback;
}
const toSupabasePhone = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^234\d{10}$/.test(digits)) return `+${digits}`;
  return null;
};
const formatLocalPhone = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (/^0\d{10}$/.test(digits)) return digits;
  if (/^234\d{10}$/.test(digits)) return `0${digits.slice(3)}`;
  return null;
};

export default function App() {
  const [rememberedUser, setRememberedUser] = useState<RememberedUser | null>(() => readRememberedUser());
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState(() => readRememberedUser()?.email ?? '');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState(() => readRememberedUser()?.phone ?? '');
  const [otp, setOtp] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [authMethod, setAuthMethod] = useState<'email' | 'phone'>(() => readRememberedUser()?.method ?? 'email');
  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>('none');
  const [amount, setAmount] = useState('');
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState<AppPage>('home');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passkeys, setPasskeys] = useState<UserPasskey[]>([]);
  const [dataNetwork, setDataNetwork] = useState('MTN');
  const [dataPlans, setDataPlans] = useState<DataPlan[]>([]);
  const [dataPlanCode, setDataPlanCode] = useState('');
  const [dataPhone, setDataPhone] = useState('');
  const [dataLoading, setDataLoading] = useState(false);
  const [airtimeNetwork, setAirtimeNetwork] = useState('MTN');
  const [airtimeAmount, setAirtimeAmount] = useState('');
  const [airtimePhone, setAirtimePhone] = useState('');
  const [billDisco, setBillDisco] = useState('01');
  const [billMeterType, setBillMeterType] = useState<'01' | '02'>('01');
  const [billMeterNo, setBillMeterNo] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billPhone, setBillPhone] = useState('');
  const [billCustomerName, setBillCustomerName] = useState('');
  const [verifiedMeterKey, setVerifiedMeterKey] = useState('');
  const [billVerifying, setBillVerifying] = useState(false);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [transferTarget, setTransferTarget] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [transferRecipientName, setTransferRecipientName] = useState('');
  const [transferRecipientContact, setTransferRecipientContact] = useState('');
  const [verifiedTransferKey, setVerifiedTransferKey] = useState('');
  const [transferVerifying, setTransferVerifying] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [readNotifKeys, setReadNotifKeys] = useState<string[]>([]);
  const [toastOrder, setToastOrder] = useState<Order | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() => getBrowserNotifPermission());
  const seenOrderStatesRef = useRef<Map<string, string>>(new Map());
  const initialOrdersLoadedRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const skipAutoLogoutUntilRef = useRef(0);
  const wasHiddenRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const performAutoLogout = useCallback(() => {
    if (!sessionRef.current) return;
    if (Date.now() < skipAutoLogoutUntilRef.current) return;
    void supabase.auth.signOut({ scope: 'local' });
    setSession(null);
    setPassword('');
    setWallet(null);
    setOrders([]);
    setProfileName('');
    setReceiptOrder(null);
    setShowNotifications(false);
    setToastOrder(null);
    setReadNotifKeys([]);
    seenOrderStatesRef.current = new Map();
    initialOrdersLoadedRef.current = false;
    setMessage('For your security, you were signed out when the app closed.');
  }, []);

  const showLiveNotification = useCallback((order: Order) => {
    setToastOrder(order);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastOrder(null);
      toastTimerRef.current = null;
    }, 6000);
    if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
      const info = describeOrderNotification(order);
      try {
        new window.Notification(info.title, { body: info.detail, tag: notificationKey(order) });
      } catch {
        // Ignore browsers that block Notification constructor directly
      }
    }
  }, []);

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setRecoveryStep('new-password');
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const user = session?.user;
    if (!user) return;
    const savedDisplayName = pickString(profileName, user.user_metadata?.display_name) || undefined;
    const userEmail = pickString(user.email) || undefined;
    const userPhone = pickString(user.phone ? (formatLocalPhone(user.phone) ?? user.phone) : '') || undefined;
    if (!userEmail && !userPhone) return;
    const nextRemembered: RememberedUser = userEmail
      ? { method: 'email', email: userEmail, phone: userPhone, displayName: savedDisplayName }
      : { method: 'phone', phone: userPhone, displayName: savedDisplayName };
    setRememberedUser(nextRemembered);
    writeRememberedUser(nextRemembered);
    setAuthMethod(nextRemembered.method);
    if (nextRemembered.email) setEmail(nextRemembered.email);
    if (nextRemembered.phone) setPhone(nextRemembered.phone);
  }, [session, profileName]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasHiddenRef.current = true;
      } else if (wasHiddenRef.current) {
        wasHiddenRef.current = false;
        performAutoLogout();
      }
    };
    const onPageHide = () => {
      if (Date.now() < skipAutoLogoutUntilRef.current) return;
      if (sessionRef.current) {
        void supabase.auth.signOut({ scope: 'local' });
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) performAutoLogout();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [performAutoLogout]);

  const refresh = useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId) return;

    const storedWallet = readStoredWallet(userId);
    const storedDataOrders = readStoredDataOrders(userId);
    if (storedWallet) setWallet(prev => prev ?? storedWallet);
    if (storedDataOrders.length > 0) setOrders(prev => mergeOrders(prev, storedDataOrders));

    const [walletResult, orderResult, dataOrderResult, transferResult, refundResult, profileResult] = await Promise.all([
      supabase.from('wallets').select('balance_kobo').eq('user_id', userId).maybeSingle(),
      supabase.from('orders').select('id,reference,amount_kobo,status,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(25),
      supabase.from('data_orders').select('id,reference,network,plan_code,plan_name,phone,selling_kobo,status,provider_response,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(25),
      supabase.from('transfers').select('id,reference,sender_id,recipient_id,sender_name,recipient_name,recipient_contact,amount_kobo,note,status,created_at').order('created_at', { ascending: false }).limit(25),
      supabase.from('refunds').select('order_reference').eq('user_id', userId),
      supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
    ]);

    if (!profileResult.error && typeof profileResult.data?.display_name === 'string') {
      setProfileName(profileResult.data.display_name.trim());
    }

    const refundedRefs = new Set(
      refundResult.error
        ? []
        : (refundResult.data ?? []).map(row => String((row as { order_reference?: unknown }).order_reference ?? '')).filter(Boolean),
    );

    const serverWalletOrders: Order[] = orderResult.error
      ? []
      : (orderResult.data ?? []).map(order => ({ ...order, type: 'wallet' as const, synced: true }));
    const serverDataOrders: Order[] = dataOrderResult.error
      ? []
      : ((dataOrderResult.data ?? []) as DataOrderRow[]).map(order => {
        const isElectricity = /^ELEC_/i.test(order.plan_code ?? '') || /^(Prepaid|Postpaid)\s*-\s*Meter/i.test(order.plan_name);
        const isAirtime = !isElectricity && (order.plan_code === 'AIRTIME' || /^Airtime\b/i.test(order.plan_name));
        const pr = order.status === 'successful' && order.provider_response && typeof order.provider_response === 'object'
          ? order.provider_response
          : null;
        const meterMatch = order.plan_name.match(/^(Prepaid|Postpaid)\s*-\s*Meter\s+(\d+)/i);
        const token = isElectricity && pr ? pickString(pr.metertoken, pr.token, pr.purchased_code) || undefined : undefined;
        const customerName = isElectricity && pr ? pickString(pr.customer_name) || undefined : undefined;
        return {
          id: order.id,
          reference: order.reference,
          amount_kobo: order.selling_kobo,
          status: refundedRefs.has(order.reference) ? 'refunded' : order.status,
          created_at: order.created_at,
          network: order.network,
          plan_name: order.plan_name,
          phone: order.phone,
          meter_no: isElectricity ? (pickString(pr?.meterno, meterMatch?.[2]) || undefined) : undefined,
          meter_type: isElectricity ? (pickString(pr?.meter_type, meterMatch?.[1]) || (order.plan_code?.endsWith('_02') ? 'Postpaid' : 'Prepaid')) : undefined,
          token,
          customer_name: customerName,
          type: isElectricity ? 'electricity' as const : isAirtime ? 'airtime' as const : 'data' as const,
          synced: true,
        };
      });
    const serverTransferOrders: Order[] = transferResult.error
      ? []
      : ((transferResult.data ?? []) as TransferRow[]).map(row => {
        const isSent = row.sender_id === userId;
        const counterparty = isSent
          ? pickString(row.recipient_name, 'FlexTopUp user')
          : pickString(row.sender_name, 'FlexTopUp user');
        return {
          id: row.id,
          reference: row.reference,
          amount_kobo: row.amount_kobo,
          status: row.status,
          created_at: row.created_at,
          type: 'transfer' as const,
          direction: isSent ? 'sent' as const : 'received' as const,
          counterparty,
          contact: isSent ? pickString(row.recipient_contact) || undefined : undefined,
          note: pickString(row.note) || undefined,
          synced: true,
        };
      });
    const serverDataByRef = new Map(serverDataOrders.map(order => [order.reference, order]));

    const reconciledLocalOrders = storedDataOrders
      .filter(order => order.synced === true || serverDataByRef.has(order.reference))
      .map(order => {
        const serverOrder = serverDataByRef.get(order.reference);
        if (serverOrder) {
          return { ...order, ...serverOrder, synced: true };
        }
        return refundedRefs.has(order.reference) ? { ...order, status: 'refunded' } : order;
      });
    const localChanged = reconciledLocalOrders.length !== storedDataOrders.length
      || reconciledLocalOrders.some((order, index) => (
        order.synced !== storedDataOrders[index]?.synced || order.status !== storedDataOrders[index]?.status
      ));
    if (localChanged) {
      writeStoredDataOrders(userId, reconciledLocalOrders);
    }

    if (walletResult.error) {
      setMessage(walletResult.error.message);
    } else {
      const serverBalanceKobo = walletResult.data?.balance_kobo ?? 0;
      const effectiveWallet = { balance_kobo: Math.max(0, serverBalanceKobo) };
      setWallet(effectiveWallet);
      writeStoredWallet(userId, effectiveWallet);
    }

    if (orderResult.error) {
      setMessage(orderResult.error.message);
    } else {
      // Put cached local orders first so authoritative server orders always win on status/amount.
      const merged = mergeOrders(reconciledLocalOrders, serverWalletOrders, serverDataOrders, serverTransferOrders);
      setOrders(merged);

      if (initialOrdersLoadedRef.current) {
        const previous = seenOrderStatesRef.current;
        const newestChanged = merged.find(order => {
          const prevStatus = previous.get(order.reference);
          return prevStatus === undefined || prevStatus !== order.status;
        });
        if (newestChanged) {
          showLiveNotification(newestChanged);
        }
      }
      const nextSeen = new Map<string, string>();
      for (const order of merged) nextSeen.set(order.reference, order.status);
      seenOrderStatesRef.current = nextSeen;
      initialOrdersLoadedRef.current = true;
    }
  }, [session, showLiveNotification]);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return;
    seenOrderStatesRef.current = new Map();
    initialOrdersLoadedRef.current = false;
    setReadNotifKeys(readStoredReadNotifs(userId));
    setNotifPermission(getBrowserNotifPermission());
    const storedWallet = readStoredWallet(userId);
    const verifiedLocalOrders = readStoredDataOrders(userId).filter(order => order.synced === true);
    if (storedWallet) setWallet(storedWallet);
    if (verifiedLocalOrders.length > 0) setOrders(verifiedLocalOrders);
    void refresh();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 30000);
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [session, refresh]);

  async function submitPhoneAuth(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const targetPhone = phone || (mode === 'login' ? rememberedUser?.phone ?? '' : '');
      const normalizedPhone = toSupabasePhone(targetPhone);
      if (!normalizedPhone) throw new Error('Enter a valid 11-digit Nigerian phone number, for example 08012345678.');
      if (!/^\d{6}$/.test(password)) {
        throw new Error('Your password must be exactly 6 digits.');
      }
      const result = mode === 'register'
        ? await supabase.auth.signUp({ phone: normalizedPhone, password, options: { data: { display_name: displayName } } })
        : await supabase.auth.signInWithPassword({ phone: normalizedPhone, password });
      if (result.error) throw result.error;
      setPassword('');
      if (mode === 'register' && !result.data.session) {
        setPhoneOtpSent(true);
        setMessage('We sent a verification code by SMS. Enter it below to finish creating your account.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Authentication failed.'); }
    finally { setBusy(false); }
  }

  async function submitEmailAuth(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const targetEmail = (email || (mode === 'login' ? rememberedUser?.email ?? '' : '')).trim();
      if (!targetEmail) throw new Error('Enter your email address.');
      if (!/^\d{6}$/.test(password)) throw new Error('Your password must be exactly 6 digits.');
      const result = mode === 'register'
        ? await supabase.auth.signUp({ email: targetEmail, password, options: { data: { display_name: displayName } } })
        : await supabase.auth.signInWithPassword({ email: targetEmail, password });
      if (result.error) throw result.error;
      setPassword('');
      if (mode === 'register' && !result.data.session) {
        setMessage('Account created. Check your email to confirm your address, then sign in.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Authentication failed.'); }
    finally { setBusy(false); }
  }

  async function verifyPhoneCode(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const normalizedPhone = toSupabasePhone(phone);
      if (!normalizedPhone) throw new Error('Enter a valid 11-digit Nigerian phone number.');
      const { error } = await supabase.auth.verifyOtp({ phone: normalizedPhone, token: otp, type: 'sms' });
      if (error) throw error;
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Code verification failed.'); }
    finally { setBusy(false); }
  }

  async function beginPasswordRecovery() {
    setBusy(true); setMessage('');
    try {
      const activeMethod = mode === 'login' && rememberedUser ? rememberedUser.method : authMethod;
      if (activeMethod === 'email') {
        const targetEmail = (email || (mode === 'login' ? rememberedUser?.email ?? '' : '')).trim();
        if (!targetEmail) throw new Error('Enter the email address on your account first.');
        const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
          redirectTo: `${window.location.origin}${window.location.pathname}`,
        });
        if (error) throw error;
        setRecoveryStep('email-sent');
        setMessage('If an account exists for that email, a password reset link will be sent.');
      } else {
        const targetPhone = phone || (mode === 'login' ? rememberedUser?.phone ?? '' : '');
        const normalizedPhone = toSupabasePhone(targetPhone);
        if (!normalizedPhone) throw new Error('Enter the 11-digit phone number on your account first.');
        const { error } = await supabase.auth.signInWithOtp({
          phone: normalizedPhone,
          options: { shouldCreateUser: false },
        });
        if (error) throw error;
        setRecoveryStep('phone-code');
        setMessage('If an account exists for that phone number, a verification code will be sent by SMS.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not start password recovery.'); }
    finally { setBusy(false); }
  }

  async function verifyRecoveryPhone(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const normalizedPhone = toSupabasePhone(phone);
      if (!normalizedPhone) throw new Error('Enter a valid 11-digit Nigerian phone number.');
      const { error } = await supabase.auth.verifyOtp({ phone: normalizedPhone, token: otp, type: 'sms' });
      if (error) throw error;
      setRecoveryStep('new-password');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Code verification failed.'); }
    finally { setBusy(false); }
  }

  async function saveRecoveredPassword(event: FormEvent) {
    event.preventDefault(); setMessage('');
    if (!/^\d{6}$/.test(newPassword)) { setMessage('Choose a password with exactly 6 digits.'); return; }
    if (newPassword !== confirmPassword) { setMessage('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword(''); setConfirmPassword('');
      setRecoveryStep('none');
      setMessage('Your password has been reset.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not reset your password.'); }
    finally { setBusy(false); }
  }

  async function fundWallet(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    const nairaAmount = Number(amount);
    if (!Number.isFinite(nairaAmount) || nairaAmount < 100 || nairaAmount > 50000) {
      setMessage('Enter an amount between ₦100 and ₦50,000.'); setBusy(false); return;
    }
    try {
      const { data, error } = await supabase.functions.invoke('create-paystack-checkout', {
        body: { amountKobo: Math.round(nairaAmount * 100), email: checkoutEmail || session?.user.email },
      });
      if (error) throw error;
      if (!data?.authorizationUrl) throw new Error('Checkout URL was not returned.');
      skipAutoLogoutUntilRef.current = Date.now() + 10 * 60 * 1000;
      window.location.assign(data.authorizationUrl);
    } catch (error) { setMessage(await getErrorMessage(error, 'Could not start checkout.')); setBusy(false); }
  }

  async function loadDataPlans(network: string) {
    setDataLoading(true);
    setDataPlans([]);
    setDataPlanCode('');
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('clubkonnect-data', {
        body: { action: 'plans', network },
      });
      if (error) throw error;
      const rawPlans = data?.plans?.[network.toUpperCase()] ?? data?.plans?.[network];
      if (!Array.isArray(rawPlans)) throw new Error('ClubKonnect plans were not returned.');
      const normalizedPlans: DataPlan[] = rawPlans
        .map((plan: Record<string, unknown>) => {
          const planNetwork = pickString(plan.network, plan.NETWORK, plan.MOBILE_NETWORK, network).toUpperCase();
          const planCode = pickString(plan.planCode, plan.PRODUCT_ID);
          const name = pickString(plan.name, plan.PRODUCT_NAME);
          const rawPrice = Number(plan.sellingPriceKobo ?? plan.priceKobo ?? plan.amountKobo);
          const sellingPriceKobo = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;
          return { network: planNetwork, planCode, name, sellingPriceKobo };
        })
        .filter(plan => plan.network.length > 0 && plan.planCode.length > 0 && plan.name.length > 0 && plan.sellingPriceKobo > 0);
      setDataPlans(normalizedPlans);
    } catch (error) {
      setMessage(await getErrorMessage(error, 'Could not load data plans.'));
    } finally {
      setDataLoading(false);
    }
  }

  async function buyData(event: FormEvent) {
    event.preventDefault();
    const userId = session?.user?.id;
    if (!userId) {
      setMessage('Sign in first to buy data.');
      return;
    }
    const selectedPlan = dataPlans.find(plan => plan.planCode === dataPlanCode);
    if (!selectedPlan) {
      setMessage('Choose a data plan first.');
      return;
    }
    const normalizedPhone = formatLocalPhone(dataPhone);
    if (!normalizedPhone) {
      setMessage('Enter a valid 11-digit Nigerian phone number, for example 08012345678.');
      return;
    }
    const currentBalanceKobo = wallet?.balance_kobo ?? readStoredWallet(userId)?.balance_kobo ?? 0;
    if (currentBalanceKobo < selectedPlan.sellingPriceKobo) {
      setMessage('Insufficient balance');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('clubkonnect-data', {
        body: {
          action: 'buy',
          network: selectedPlan.network,
          planCode: selectedPlan.planCode,
          planName: selectedPlan.name,
          amountKobo: selectedPlan.sellingPriceKobo,
          phone: normalizedPhone,
        },
      });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'The data purchase did not complete.');
      }

      const rawResponse = data as Record<string, unknown>;
      const serverBalance = rawResponse.balanceKobo;
      const serverReference = pickString(rawResponse.reference);
      const serverPlanName = pickString(rawResponse.planName, rawResponse.plan_name);
      const debitedOnServer = rawResponse.debited === true && serverReference.length > 0 && serverPlanName.length > 0;

      if (!debitedOnServer) {
        await refresh();
        throw new Error(
          'Your wallet was not debited and no data was sent because the live clubkonnect-data Edge Function on Supabase is still the old plans-only version. Redeploy supabase-app/supabase/functions/clubkonnect-data with CLUBKONNECT_USERID and CLUBKONNECT_APIKEY secrets to enable real data delivery.',
        );
      }

      const rawAmount = Number(rawResponse.amountKobo ?? rawResponse.amount_kobo);
      const amountKobo = Number.isFinite(rawAmount) && rawAmount > 0
        ? Math.round(rawAmount)
        : selectedPlan.sellingPriceKobo;
      const network = pickString(rawResponse.network, selectedPlan.network, dataNetwork).toUpperCase();
      const phoneNumber = pickString(rawResponse.phone, normalizedPhone);
      const createdAt = pickString(rawResponse.createdAt, rawResponse.created_at, new Date().toISOString());
      const orderStatus = rawResponse.status === 'pending' ? 'pending' : 'successful';

      const nextBalanceKobo = typeof serverBalance === 'number' && Number.isFinite(serverBalance)
        ? Math.max(0, Math.round(serverBalance))
        : Math.max(0, currentBalanceKobo - amountKobo);

      const newOrder: Order = {
        id: serverReference,
        reference: serverReference,
        amount_kobo: amountKobo,
        status: orderStatus,
        created_at: createdAt,
        network,
        plan_name: serverPlanName,
        phone: phoneNumber,
        type: 'data',
        synced: true,
      };

      const updatedStoredOrders = mergeOrders([newOrder], readStoredDataOrders(userId).filter(order => order.synced === true))
        .filter(order => order.type === 'data' || order.type === 'airtime' || order.type === 'electricity');
      writeStoredDataOrders(userId, updatedStoredOrders);

      const updatedWallet: Wallet = { balance_kobo: nextBalanceKobo };
      setWallet(updatedWallet);
      writeStoredWallet(userId, updatedWallet);
      setOrders(prev => mergeOrders([newOrder], prev));

      await refresh();

      seenOrderStatesRef.current.set(newOrder.reference, newOrder.status);
      showLiveNotification(newOrder);
      setReceiptOrder(newOrder);
      setMessage('');
    } catch (error) {
      const errorText = await getErrorMessage(error, 'Could not buy data.');
      if (/INSUFFICIENT_APIBALANCE|INSUFFICIENT_API_BALANCE/i.test(errorText)) {
        setMessage('Data order is pending. Your wallet was refunded—please try again shortly.');
      } else {
        setMessage(errorText);
      }
    } finally {
      setBusy(false);
    }
  }

  async function buyAirtime(event: FormEvent) {
    event.preventDefault();
    const userId = session?.user?.id;
    if (!userId) {
      setMessage('Sign in first to buy airtime.');
      return;
    }
    const normalizedPhone = formatLocalPhone(airtimePhone);
    if (!normalizedPhone) {
      setMessage('Enter a valid 11-digit Nigerian phone number, for example 08012345678.');
      return;
    }
    const amountNaira = Number(airtimeAmount);
    if (!Number.isFinite(amountNaira) || !Number.isInteger(amountNaira) || amountNaira < 50 || amountNaira > 50000) {
      setMessage('Enter a whole amount between ₦50 and ₦50,000.');
      return;
    }
    const amountKobo = Math.round(amountNaira * 100);
    const currentBalanceKobo = wallet?.balance_kobo ?? readStoredWallet(userId)?.balance_kobo ?? 0;
    if (currentBalanceKobo < amountKobo) {
      setMessage('Insufficient balance');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('clubkonnect-data', {
        body: {
          action: 'airtime',
          network: airtimeNetwork,
          amountNaira,
          phone: normalizedPhone,
        },
      });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'The airtime purchase did not complete.');
      }

      const rawResponse = data as Record<string, unknown>;
      const serverBalance = rawResponse.balanceKobo;
      const serverReference = pickString(rawResponse.reference);
      const serverPlanName = pickString(rawResponse.planName, rawResponse.plan_name, `Airtime - ₦${amountNaira}`);
      const debitedOnServer = rawResponse.debited === true && serverReference.length > 0;

      if (!debitedOnServer) {
        await refresh();
        throw new Error(
          'Your wallet was not debited because the live clubkonnect-data Edge Function needs to be updated with airtime support. Redeploy the updated clubkonnect-data function to enable airtime purchases.',
        );
      }

      const rawAmount = Number(rawResponse.amountKobo ?? rawResponse.amount_kobo);
      const finalAmountKobo = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount) : amountKobo;
      const network = pickString(rawResponse.network, airtimeNetwork).toUpperCase();
      const phoneNumber = pickString(rawResponse.phone, normalizedPhone);
      const createdAt = pickString(rawResponse.createdAt, rawResponse.created_at, new Date().toISOString());
      const orderStatus = rawResponse.status === 'pending' ? 'pending' : 'successful';

      const nextBalanceKobo = typeof serverBalance === 'number' && Number.isFinite(serverBalance)
        ? Math.max(0, Math.round(serverBalance))
        : Math.max(0, currentBalanceKobo - finalAmountKobo);

      const newOrder: Order = {
        id: serverReference,
        reference: serverReference,
        amount_kobo: finalAmountKobo,
        status: orderStatus,
        created_at: createdAt,
        network,
        plan_name: serverPlanName,
        phone: phoneNumber,
        type: 'airtime',
        synced: true,
      };

      const updatedStoredOrders = mergeOrders([newOrder], readStoredDataOrders(userId).filter(order => order.synced === true))
        .filter(order => order.type === 'data' || order.type === 'airtime' || order.type === 'electricity');
      writeStoredDataOrders(userId, updatedStoredOrders);

      const updatedWallet: Wallet = { balance_kobo: nextBalanceKobo };
      setWallet(updatedWallet);
      writeStoredWallet(userId, updatedWallet);
      setOrders(prev => mergeOrders([newOrder], prev));

      await refresh();

      seenOrderStatesRef.current.set(newOrder.reference, newOrder.status);
      showLiveNotification(newOrder);
      setAirtimeAmount('');
      setReceiptOrder(newOrder);
      setMessage('');
    } catch (error) {
      const errorText = await getErrorMessage(error, 'Could not buy airtime.');
      if (/INSUFFICIENT_APIBALANCE|INSUFFICIENT_API_BALANCE/i.test(errorText)) {
        setMessage('Airtime order is pending. Your wallet was refunded—please try again shortly.');
      } else {
        setMessage(errorText);
      }
    } finally {
      setBusy(false);
    }
  }

  async function verifyElectricityMeter() {
    const meterNo = billMeterNo.replace(/\D/g, '');
    if (meterNo.length < 6 || meterNo.length > 20) {
      setMessage('Enter a valid meter number (6 to 20 digits).');
      return;
    }
    setBillVerifying(true);
    setBillCustomerName('');
    setVerifiedMeterKey('');
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('clubkonnect-data', {
        body: {
          action: 'verify-electricity',
          disco: billDisco,
          meterType: billMeterType,
          meterNo,
        },
      });
      if (error) throw error;
      if (!data?.success || typeof data?.customerName !== 'string' || !data.customerName.trim()) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'Could not verify that meter number.');
      }
      setBillCustomerName(data.customerName.trim());
      setVerifiedMeterKey(`${billDisco}:${billMeterType}:${meterNo}`);
    } catch (error) {
      setMessage(await getErrorMessage(error, 'Could not verify meter number. Make sure the updated Edge Function is deployed.'));
    } finally {
      setBillVerifying(false);
    }
  }

  async function payElectricity(event: FormEvent) {
    event.preventDefault();
    const userId = session?.user?.id;
    if (!userId) {
      setMessage('Sign in first to pay electricity bills.');
      return;
    }
    const meterNo = billMeterNo.replace(/\D/g, '');
    const currentKey = `${billDisco}:${billMeterType}:${meterNo}`;
    if (verifiedMeterKey !== currentKey || !billCustomerName) {
      setMessage('Tap "Verify meter" first to confirm the customer name.');
      return;
    }
    const amountNaira = Number(billAmount);
    if (!Number.isFinite(amountNaira) || !Number.isInteger(amountNaira) || amountNaira < 1000 || amountNaira > 500000) {
      setMessage('Enter a whole amount between ₦1,000 and ₦500,000.');
      return;
    }
    const normalizedPhone = formatLocalPhone(billPhone);
    if (!normalizedPhone) {
      setMessage('Enter a valid 11-digit Nigerian phone number, for example 08012345678.');
      return;
    }
    const amountKobo = Math.round(amountNaira * 100);
    const currentBalanceKobo = wallet?.balance_kobo ?? readStoredWallet(userId)?.balance_kobo ?? 0;
    if (currentBalanceKobo < amountKobo) {
      setMessage('Insufficient balance');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('clubkonnect-data', {
        body: {
          action: 'electricity',
          disco: billDisco,
          meterType: billMeterType,
          meterNo,
          amountNaira,
          phone: normalizedPhone,
          customerName: billCustomerName,
        },
      });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'The electricity payment did not complete.');
      }

      const rawResponse = data as Record<string, unknown>;
      const serverReference = pickString(rawResponse.reference);
      const debitedOnServer = rawResponse.debited === true && serverReference.length > 0;
      if (!debitedOnServer) {
        await refresh();
        throw new Error('Your wallet was not debited. Redeploy the updated clubkonnect-data Edge Function to enable electricity bill payments.');
      }

      const disco = ELECTRICITY_DISCOS.find(d => d.code === billDisco);
      const meterLabel = billMeterType === '02' ? 'Postpaid' : 'Prepaid';
      const rawAmount = Number(rawResponse.amountKobo ?? rawResponse.amount_kobo);
      const finalAmountKobo = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount) : amountKobo;
      const serverBalance = rawResponse.balanceKobo;
      const nextBalanceKobo = typeof serverBalance === 'number' && Number.isFinite(serverBalance)
        ? Math.max(0, Math.round(serverBalance))
        : Math.max(0, currentBalanceKobo - finalAmountKobo);

      const newOrder: Order = {
        id: serverReference,
        reference: serverReference,
        amount_kobo: finalAmountKobo,
        status: rawResponse.status === 'pending' ? 'pending' : 'successful',
        created_at: pickString(rawResponse.createdAt, rawResponse.created_at, new Date().toISOString()),
        network: pickString(rawResponse.network, disco?.short, billDisco),
        plan_name: pickString(rawResponse.planName, `${meterLabel} - Meter ${meterNo}`),
        phone: pickString(rawResponse.phone, normalizedPhone),
        meter_no: pickString(rawResponse.meterNo, meterNo),
        meter_type: pickString(rawResponse.meterType, meterLabel),
        customer_name: pickString(rawResponse.customerName, billCustomerName) || undefined,
        token: pickString(rawResponse.token) || undefined,
        type: 'electricity',
        synced: true,
      };

      const updatedStoredOrders = mergeOrders([newOrder], readStoredDataOrders(userId).filter(order => order.synced === true))
        .filter(order => order.type === 'data' || order.type === 'airtime' || order.type === 'electricity');
      writeStoredDataOrders(userId, updatedStoredOrders);

      const updatedWallet: Wallet = { balance_kobo: nextBalanceKobo };
      setWallet(updatedWallet);
      writeStoredWallet(userId, updatedWallet);
      setOrders(prev => mergeOrders([newOrder], prev));

      await refresh();

      seenOrderStatesRef.current.set(newOrder.reference, newOrder.status);
      showLiveNotification(newOrder);
      setBillAmount('');
      setTokenCopied(false);
      setReceiptOrder(newOrder);
      setMessage('');
    } catch (error) {
      const errorText = await getErrorMessage(error, 'Could not complete electricity payment.');
      if (/INSUFFICIENT_APIBALANCE|INSUFFICIENT_API_BALANCE/i.test(errorText)) {
        setMessage('Electricity order is pending. Your wallet was refunded—please try again shortly.');
      } else {
        setMessage(errorText);
      }
    } finally {
      setBusy(false);
    }
  }

  async function verifyTransferRecipient() {
    const identifier = transferTarget.trim();
    if (!identifier) {
      setMessage('Enter the receiver email address or 11-digit phone number.');
      return;
    }
    setTransferVerifying(true);
    setTransferRecipientName('');
    setTransferRecipientContact('');
    setVerifiedTransferKey('');
    setMessage('');
    try {
      const { data, error } = await supabase.rpc('lookup_transfer_recipient', { p_identifier: identifier });
      if (error) throw error;
      const result = data as { found?: boolean; display_name?: string; masked_contact?: string; error?: string } | null;
      if (!result?.found || !result.display_name) {
        throw new Error(result?.error || 'Could not find that FlexTopUp user.');
      }
      setTransferRecipientName(result.display_name);
      setTransferRecipientContact(result.masked_contact || '');
      setVerifiedTransferKey(identifier.toLowerCase());
    } catch (error) {
      setMessage(await getErrorMessage(error, 'Could not verify receiver. Run the transfers SQL in Supabase first.'));
    } finally {
      setTransferVerifying(false);
    }
  }

  async function sendTransfer(event: FormEvent) {
    event.preventDefault();
    const userId = session?.user?.id;
    if (!userId) {
      setMessage('Sign in first to send a transfer.');
      return;
    }
    const identifier = transferTarget.trim();
    if (verifiedTransferKey !== identifier.toLowerCase() || !transferRecipientName) {
      setMessage('Tap "Verify receiver" first to confirm who you are paying.');
      return;
    }
    const amountNaira = Number(transferAmount);
    if (!Number.isFinite(amountNaira) || !Number.isInteger(amountNaira) || amountNaira < 50 || amountNaira > 500000) {
      setMessage('Enter a whole amount between ₦50 and ₦500,000.');
      return;
    }
    const amountKobo = Math.round(amountNaira * 100);
    const currentBalanceKobo = wallet?.balance_kobo ?? readStoredWallet(userId)?.balance_kobo ?? 0;
    if (currentBalanceKobo < amountKobo) {
      setMessage('Insufficient balance');
      return;
    }
    const cleanNote = transferNote.trim().slice(0, 120);

    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase.rpc('send_wallet_transfer', {
        p_identifier: identifier,
        p_amount_kobo: amountKobo,
        p_note: cleanNote,
      });
      if (error) throw error;
      const result = data as {
        success?: boolean;
        error?: string;
        reference?: string;
        amount_kobo?: number;
        balance_kobo?: number;
        recipient_name?: string;
        recipient_contact?: string;
        note?: string;
        created_at?: string;
      } | null;
      if (!result?.success || !result.reference) {
        throw new Error(result?.error || 'Could not complete this transfer.');
      }

      const nextBalanceKobo = typeof result.balance_kobo === 'number' && Number.isFinite(result.balance_kobo)
        ? Math.max(0, Math.round(result.balance_kobo))
        : Math.max(0, currentBalanceKobo - amountKobo);
      const updatedWallet: Wallet = { balance_kobo: nextBalanceKobo };
      setWallet(updatedWallet);
      writeStoredWallet(userId, updatedWallet);

      const newOrder: Order = {
        id: result.reference,
        reference: result.reference,
        amount_kobo: typeof result.amount_kobo === 'number' ? result.amount_kobo : amountKobo,
        status: 'successful',
        created_at: result.created_at || new Date().toISOString(),
        type: 'transfer',
        direction: 'sent',
        counterparty: result.recipient_name || transferRecipientName,
        contact: result.recipient_contact || transferRecipientContact || undefined,
        note: pickString(result.note, cleanNote) || undefined,
        synced: true,
      };

      setOrders(prev => mergeOrders([newOrder], prev));
      seenOrderStatesRef.current.set(newOrder.reference, newOrder.status);
      showLiveNotification(newOrder);
      await refresh();

      setTransferAmount('');
      setTransferNote('');
      setReceiptOrder(newOrder);
      setMessage('');
    } catch (error) {
      setMessage(await getErrorMessage(error, 'Could not complete transfer.'));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    setPassword('');
    setWallet(null);
    setOrders([]);
    setProfileName('');
    setReceiptOrder(null);
    setShowNotifications(false);
    setToastOrder(null);
    setReadNotifKeys([]);
    setTransferTarget('');
    setTransferAmount('');
    setTransferNote('');
    setTransferRecipientName('');
    setTransferRecipientContact('');
    setVerifiedTransferKey('');
    seenOrderStatesRef.current = new Map();
    initialOrdersLoadedRef.current = false;
  }

  function markNotificationRead(order: Order) {
    const userId = session?.user?.id;
    const key = notificationKey(order);
    setReadNotifKeys(prev => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      if (userId) writeStoredReadNotifs(userId, next);
      return next;
    });
  }

  function markAllNotificationsRead() {
    const userId = session?.user?.id;
    const allKeys = Array.from(new Set([...readNotifKeys, ...orders.map(notificationKey)]));
    setReadNotifKeys(allKeys);
    if (userId) writeStoredReadNotifs(userId, allKeys);
  }

  async function enablePhoneNotifications() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const result = await window.Notification.requestPermission();
      setNotifPermission(result);
    } catch {
      setNotifPermission(window.Notification.permission);
    }
  }

  function passkeyAvailable() {
    return typeof window !== 'undefined' && window.isSecureContext && 'PublicKeyCredential' in window;
  }

  function isInEmbeddedFrame() {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }

  function formatPasskeyError(error: unknown, fallback: string) {
    const text = error instanceof Error ? error.message : fallback;
    if (/publickey-credentials-|permissions policy|not enabled in this document|web authentication/i.test(text)) {
      return 'Fingerprint sign-in is blocked inside this preview window by your browser. Open your live FlexTopUp site directly in Chrome/Safari (for example, your GitHub Pages link) to use fingerprint sign-in.';
    }
    return text;
  }

  async function signInWithPasskey() {
    setBusy(true); setMessage('');
    skipAutoLogoutUntilRef.current = Date.now() + 2 * 60 * 1000;
    try {
      if (!passkeyAvailable()) throw new Error('Passkey sign-in requires a supported browser and a secure HTTPS connection.');
      const { error } = await supabase.auth.signInWithPasskey();
      if (error) throw error;
    } catch (error) { setMessage(formatPasskeyError(error, 'Passkey sign-in failed.')); }
    finally { setBusy(false); skipAutoLogoutUntilRef.current = 0; }
  }

  async function refreshPasskeys() {
    const { data, error } = await supabase.auth.passkey.list();
    if (error) throw error;
    setPasskeys(data ?? []);
  }

  async function registerPasskey() {
    setBusy(true); setMessage('');
    skipAutoLogoutUntilRef.current = Date.now() + 2 * 60 * 1000;
    try {
      if (!passkeyAvailable()) throw new Error('Passkeys require a supported browser and a secure HTTPS connection.');
      const { error } = await supabase.auth.registerPasskey();
      if (error) throw error;
      await refreshPasskeys();
      setMessage('Passkey added. You can now sign in with your device biometrics, PIN, or security key.');
    } catch (error) { setMessage(formatPasskeyError(error, 'Could not add a passkey.')); }
    finally { setBusy(false); skipAutoLogoutUntilRef.current = 0; }
  }

  async function removePasskey(passkeyId: string) {
    if (!window.confirm('Remove this passkey from your account?')) return;
    setBusy(true); setMessage('');
    try {
      const { error } = await supabase.auth.passkey.delete({ passkeyId });
      if (error) throw error;
      await refreshPasskeys();
      setMessage('Passkey removed.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not remove the passkey.'); }
    finally { setBusy(false); }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!session || !newName.trim()) return;
    setBusy(true); setMessage('');
    try {
      const { error: authError } = await supabase.auth.updateUser({ data: { display_name: newName.trim() } });
      if (authError) throw authError;
      const { error: profileError } = await supabase.from('profiles').update({ display_name: newName.trim() }).eq('id', session.user.id);
      if (profileError) throw profileError;
      setProfileName(newName.trim());
      setMessage('Your name has been updated.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not update your name.'); }
    finally { setBusy(false); }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault(); setMessage('');
    if (!/^\d{6}$/.test(newPassword)) { setMessage('Choose a password with exactly 6 digits.'); return; }
    if (newPassword !== confirmPassword) { setMessage('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword(''); setConfirmPassword('');
      setMessage('Your password has been changed.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not change your password.'); }
    finally { setBusy(false); }
  }

  if (loading) return <main className="shell"><p>Loading FlexTopUp…</p></main>;

  const rawGreetingName = pickString(
    profileName,
    session?.user?.user_metadata?.display_name,
    session?.user?.email?.split('@')[0],
  );
  const greetingName = rawGreetingName ? rawGreetingName.split(/\s+/)[0] : '';

  const readNotifSet = new Set(readNotifKeys);
  const unreadNotifCount = session ? orders.filter(order => !readNotifSet.has(notificationKey(order))).length : 0;

  return <main className="shell">
    <header className="top">
      <div className="brand"><span className="bolt">⚡</span><div><h1>FlexTopUp</h1><p>Wallet & payments</p></div></div>
      {session && recoveryStep === 'none' && (
        <button
          type="button"
          className={`notif-btn${showNotifications ? ' active' : ''}`}
          aria-label={unreadNotifCount > 0 ? `Notifications, ${unreadNotifCount} unread` : 'Notifications'}
          onClick={() => {
            setReceiptOrder(null);
            setShowNotifications(prev => !prev);
            setMessage('');
            void refresh();
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          {unreadNotifCount > 0 && <span className="notif-badge">{unreadNotifCount > 9 ? '9+' : unreadNotifCount}</span>}
        </button>
      )}
    </header>
    <OfflineIndicator />
    {session && toastOrder && (() => {
      const info = describeOrderNotification(toastOrder);
      return <div className="notif-toast" role="status" aria-live="polite">
        <button
          type="button"
          className="notif-toast-main"
          onClick={() => {
            markNotificationRead(toastOrder);
            setShowNotifications(false);
            setReceiptOrder(toastOrder);
            setToastOrder(null);
            setMessage('');
          }}
        >
          <span className={`notif-dot ${info.badgeClass}`} aria-hidden="true">{info.icon}</span>
          <span><strong>{info.title}</strong><small>{info.detail}</small></span>
        </button>
        <button type="button" className="notif-toast-close" aria-label="Dismiss notification" onClick={() => setToastOrder(null)}>×</button>
      </div>;
    })()}
    {message && <div className="notice" role="status">{message}</div>}
    {recoveryStep === 'new-password' ? <section className="panel auth">
      <h2>Choose a new password</h2>
      <p className="muted">Set a new six-digit numeric password for your account.</p>
      <form className="stack" onSubmit={saveRecoveredPassword}>
        <label>New 6-digit password<input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
        <label>Confirm new password<input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Reset password'}</button>
      </form>
    </section> : recoveryStep === 'phone-code' ? <section className="panel auth">
      <h2>Verify your phone</h2>
      <p className="muted">Enter the SMS code sent to {phone} to reset your password.</p>
      <form className="stack" onSubmit={verifyRecoveryPhone}>
        <label>6-digit SMS code<input value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6} required /></label>
        <button className="primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify code'}</button>
      </form>
      <button className="link" onClick={() => { setRecoveryStep('none'); setMessage(''); }}>Back to sign in</button>
    </section> : recoveryStep === 'email-sent' ? <section className="panel auth">
      <h2>Check your email</h2>
      <p className="muted">Open the password reset link in your email. It will return you here to choose a new password.</p>
      <button className="link" onClick={() => { setRecoveryStep('none'); setMessage(''); }}>Back to sign in</button>
    </section> : !session ? (() => {
      const saved = !phoneOtpSent && mode === 'login' ? rememberedUser : null;
      const savedLabel = saved ? pickString(saved.displayName, saved.email?.split('@')[0], 'FlexTopUp user') : '';
      const savedFirstName = savedLabel ? savedLabel.split(/\s+/)[0] : '';
      const savedContact = saved ? (saved.method === 'email' ? saved.email : saved.phone) ?? '' : '';
      const savedInitial = savedLabel ? savedLabel.charAt(0).toUpperCase() : 'F';
      const switchAccount = () => {
        clearRememberedUser();
        setRememberedUser(null);
        setEmail('');
        setPhone('');
        setPassword('');
        setMode('login');
        setMessage('');
      };
      return <section className="panel auth">
        <h2>{phoneOtpSent ? 'Verify your phone' : mode === 'login' ? (savedFirstName ? `Welcome back, ${savedFirstName}` : 'Welcome back') : 'Create your account'}</h2>
        <p className="muted">{phoneOtpSent ? `Enter the SMS code sent to ${phone}.` : mode === 'login' ? (saved ? 'Use your fingerprint or 6-digit password to continue.' : 'Sign in quickly with your fingerprint or password.') : 'Register with your email address or phone number.'}</p>
        {saved && (
          <div className="saved-account">
            <span className="saved-avatar" aria-hidden="true">{savedInitial}</span>
            <div className="saved-copy">
              <strong>{savedLabel}</strong>
              <small>{savedContact}</small>
            </div>
            <button type="button" className="quiet" onClick={switchAccount}>Switch</button>
          </div>
        )}
        {!phoneOtpSent && mode === 'login' && (
          <div className="fingerprint-wrap">
            <button
              type="button"
              className="fingerprint-login"
              onClick={() => void signInWithPasskey()}
              disabled={busy || !passkeyAvailable()}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
                <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
                <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
                <path d="M2 12a10 10 0 0 1 18-6" />
                <path d="M2 16h.01" />
                <path d="M21.8 16c.2-2 .131-5.354 0-6" />
                <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
                <path d="M8.65 22c.21-.66.45-1.32.57-2" />
                <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
              </svg>
              <span>{busy ? 'Please wait…' : 'Sign in with fingerprint'}</span>
            </button>
            {!passkeyAvailable() && <p className="footnote">Fingerprint sign-in needs a supported browser over HTTPS.</p>}
            {passkeyAvailable() && isInEmbeddedFrame() && <p className="footnote">Open FlexTopUp directly in your browser (not inside a preview window) to use fingerprint sign-in.</p>}
            <div className="divider">{saved ? 'or enter your password' : 'or use your password'}</div>
          </div>
        )}
        {!phoneOtpSent && !saved && <div className="row">
          <button type="button" className={authMethod === 'email' ? 'primary' : 'secondary'} onClick={() => { setAuthMethod('email'); setMessage(''); }}>Email</button>
          <button type="button" className={authMethod === 'phone' ? 'primary' : 'secondary'} onClick={() => { setAuthMethod('phone'); setMessage(''); }}>Phone</button>
        </div>}
        {phoneOtpSent ? <form onSubmit={verifyPhoneCode} className="stack">
          <label>6-digit SMS code<input value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6} required /></label>
          <button className="primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify and create account'}</button>
        </form> : saved ? <form onSubmit={saved.method === 'email' ? submitEmailAuth : submitPhoneAuth} className="stack">
          <label>6-digit password<input type="password" value={password} onChange={e => setPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" required autoComplete="current-password" /></label>
          <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form> : authMethod === 'email' ? <form onSubmit={submitEmailAuth} className="stack">
          {mode === 'register' && <label>Full name<input value={displayName} onChange={e => setDisplayName(e.target.value)} required autoComplete="name" /></label>}
          <label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
          <label>6-digit password<input type="password" value={password} onChange={e => setPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in with email' : 'Create account with email'}</button>
        </form> : <form onSubmit={submitPhoneAuth} className="stack">
          {mode === 'register' && <label>Full name<input value={displayName} onChange={e => setDisplayName(e.target.value)} required autoComplete="name" /></label>}
          <label>Phone number<input value={phone} onChange={e => setPhone(e.target.value.replace(/[^\d\s()-]/g, ''))} placeholder="08012345678" type="tel" inputMode="tel" autoComplete="tel" maxLength={14} required /></label>
          <label>6-digit password<input type="password" value={password} onChange={e => setPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        </form>}
        {!phoneOtpSent && <div className="auth-links">
          {saved
            ? <button className="link" type="button" onClick={switchAccount}>Use another account</button>
            : <button className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setMessage(''); }}>{mode === 'login' ? 'New here? Create an account' : 'Already registered? Sign in'}</button>}
          {mode === 'login' && <button className="link" onClick={() => void beginPasswordRecovery()} disabled={busy}>Forgot password?</button>}
        </div>}
        <p className="footnote">{mode === 'login' ? 'New to fingerprint sign-in? Sign in once, then add your fingerprint in Settings. ' : ''}You will be signed out automatically when you close the app.</p>
        <PWAInstallButton variant="compact" />
      </section>;
    })() : <>
      {showNotifications ? (
        <section className="panel" aria-label="Notifications">
          <div className="row">
            <div>
              <h2>Notifications</h2>
              <p className="muted">{unreadNotifCount > 0 ? `${unreadNotifCount} unread update${unreadNotifCount === 1 ? '' : 's'}` : 'You are all caught up.'}</p>
            </div>
            <div className="notif-actions">
              {unreadNotifCount > 0 && <button type="button" className="quiet" onClick={markAllNotificationsRead}>Mark all read</button>}
              <button type="button" className="quiet" onClick={() => setShowNotifications(false)}>Close</button>
            </div>
          </div>
          {notifPermission === 'default' && (
            <button type="button" className="secondary passkey-add" onClick={() => void enablePhoneNotifications()}>
              Enable phone alerts
            </button>
          )}
          {notifPermission === 'granted' && (
            <p className="footnote notif-state">Phone alerts are turned on for new orders and refunds.</p>
          )}
          {notifPermission === 'denied' && (
            <p className="footnote notif-state">Browser alerts are blocked. You will still see all updates here.</p>
          )}
          {orders.length === 0 ? (
            <p className="empty">No notifications yet. Your wallet funding, data, airtime, and bill updates will appear here.</p>
          ) : (
            <div className="notif-list">
              {orders.map(order => {
                const key = notificationKey(order);
                const unread = !readNotifSet.has(key);
                const info = describeOrderNotification(order);
                return (
                  <button
                    type="button"
                    key={key}
                    className={`notif-item${unread ? ' unread' : ''}`}
                    onClick={() => {
                      markNotificationRead(order);
                      setShowNotifications(false);
                      setReceiptOrder(order);
                      setMessage('');
                    }}
                  >
                    <span className={`notif-dot ${info.badgeClass}`} aria-hidden="true">{info.icon}</span>
                    <span className="notif-copy">
                      <strong>{info.title}</strong>
                      <small>{info.detail}</small>
                      <small>{new Date(order.created_at).toLocaleString()}</small>
                    </span>
                    {unread && <span className="notif-unread-dot" aria-label="Unread" />}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      ) : receiptOrder ? (() => {
        const orderDate = new Date(receiptOrder.created_at);
        const statusKey = receiptOrder.status === 'refunded' ? 'refunded' : receiptOrder.status;
        const badgeClass = statusKey === 'refunded' ? 'failed' : statusKey;
        const statusIcon = statusKey === 'successful' ? '✓' : statusKey === 'pending' ? '…' : statusKey === 'refunded' ? '↩' : '×';
        const statusTitle = statusKey === 'successful' ? 'Successful' : statusKey === 'pending' ? 'Pending' : statusKey === 'refunded' ? 'Refunded' : 'Failed';
        const isTransferOrder = receiptOrder.type === 'transfer' || receiptOrder.reference.startsWith('ftx_');
        const isElectricityOrder = !isTransferOrder && (receiptOrder.type === 'electricity' || /^(Prepaid|Postpaid)\s*-\s*Meter/i.test(receiptOrder.plan_name ?? ''));
        const isAirtimeOrder = !isTransferOrder && !isElectricityOrder && (receiptOrder.type === 'airtime' || /^Airtime\b/i.test(receiptOrder.plan_name ?? ''));
        const isDataOrder = !isTransferOrder && !isElectricityOrder && !isAirtimeOrder && (receiptOrder.type === 'data' || Boolean(receiptOrder.plan_name || receiptOrder.network));
        const orderLabel = isTransferOrder
          ? (receiptOrder.direction === 'received' ? 'incoming transfer' : 'transfer')
          : isElectricityOrder ? 'electricity bill payment' : isAirtimeOrder ? 'airtime purchase' : isDataOrder ? 'data purchase' : 'wallet funding';
        const statusSubtitle = isTransferOrder
          ? (receiptOrder.direction === 'received' ? 'Money was added to your FlexTopUp wallet.' : 'Money was sent instantly to the recipient.')
          : statusKey === 'successful'
            ? `Your ${orderLabel} was completed.`
            : statusKey === 'pending'
              ? `Your ${isElectricityOrder ? 'electricity' : isAirtimeOrder ? 'airtime' : isDataOrder ? 'data' : ''} order is being processed.`.replace(/\s+/g, ' ')
              : statusKey === 'refunded'
                ? 'This order was refunded back to your wallet.'
                : 'This order could not be completed.';
        const formattedDate = Number.isNaN(orderDate.getTime())
          ? receiptOrder.created_at
          : orderDate.toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
        const formattedTime = Number.isNaN(orderDate.getTime())
          ? '—'
          : orderDate.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
        const copyToken = async (token: string) => {
          try {
            await navigator.clipboard.writeText(token);
            setTokenCopied(true);
          } catch {
            setTokenCopied(false);
          }
        };
        return <section className="panel receipt-page" aria-label="Transaction receipt">
          <div className="receipt-hero">
            <span className={`receipt-icon ${badgeClass}`} aria-hidden="true">{statusIcon}</span>
            <h2>{isTransferOrder ? (receiptOrder.direction === 'received' ? 'Transfer received' : 'Transfer sent') : statusTitle}</h2>
            <p className="muted">{statusSubtitle}</p>
            <strong className="receipt-amount">{isTransferOrder ? `${receiptOrder.direction === 'received' ? '+' : '-'}${naira(receiptOrder.amount_kobo)}` : naira(receiptOrder.amount_kobo)}</strong>
          </div>
          {isElectricityOrder && receiptOrder.token && <div className="token-box">
            <span className="muted">Prepaid meter token</span>
            <strong>{receiptOrder.token}</strong>
            <button type="button" className="secondary" onClick={() => void copyToken(receiptOrder.token!)}>
              {tokenCopied ? 'Token copied' : 'Copy token'}
            </button>
          </div>}
          <dl className="receipt-details">
            <div><dt>Status</dt><dd><span className={`status ${badgeClass}`}>{statusKey}</span></dd></div>
            <div><dt>Type</dt><dd>{isTransferOrder ? (receiptOrder.direction === 'received' ? 'Transfer received' : 'Wallet transfer') : isElectricityOrder ? 'Electricity bill' : isAirtimeOrder ? 'Airtime' : isDataOrder ? 'Data bundle' : 'Wallet funding'}</dd></div>
            {isTransferOrder && receiptOrder.counterparty && <div><dt>{receiptOrder.direction === 'received' ? 'From' : 'To'}</dt><dd>{receiptOrder.counterparty}</dd></div>}
            {isTransferOrder && receiptOrder.contact && <div><dt>Account</dt><dd>{receiptOrder.contact}</dd></div>}
            {isTransferOrder && receiptOrder.note && <div><dt>Note</dt><dd>{receiptOrder.note}</dd></div>}
            {receiptOrder.network && <div><dt>{isElectricityOrder ? 'Provider' : 'Network'}</dt><dd>{isElectricityOrder ? getDiscoName(receiptOrder.network) : receiptOrder.network}</dd></div>}
            {isElectricityOrder && receiptOrder.meter_type && <div><dt>Meter type</dt><dd>{receiptOrder.meter_type}</dd></div>}
            {isElectricityOrder && receiptOrder.meter_no && <div><dt>Meter number</dt><dd>{receiptOrder.meter_no}</dd></div>}
            {isElectricityOrder && receiptOrder.customer_name && <div><dt>Customer name</dt><dd>{receiptOrder.customer_name}</dd></div>}
            {!isTransferOrder && !isElectricityOrder && !isAirtimeOrder && receiptOrder.plan_name && <div><dt>Plan</dt><dd>{receiptOrder.plan_name}</dd></div>}
            {receiptOrder.phone && <div><dt>Phone number</dt><dd>{receiptOrder.phone}</dd></div>}
            <div><dt>Date</dt><dd>{formattedDate}</dd></div>
            <div><dt>Time</dt><dd>{formattedTime}</dd></div>
            <div><dt>Reference</dt><dd><code>{receiptOrder.reference}</code></dd></div>
          </dl>
          <div className="stack">
            <button type="button" className="primary" onClick={() => { setReceiptOrder(null); setTokenCopied(false); setPage('home'); setMessage(''); }}>Done</button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setReceiptOrder(null);
                setTokenCopied(false);
                setMessage('');
                if (isTransferOrder) {
                  setPage('transfer');
                } else if (isElectricityOrder) {
                  setPage('bills');
                } else if (isAirtimeOrder) {
                  setPage('airtime');
                } else {
                  setPage('data');
                  if (dataPlans.length === 0) void loadDataPlans(dataNetwork);
                }
              }}
            >
              {isTransferOrder ? 'Send another transfer' : isElectricityOrder ? 'Pay another bill' : isAirtimeOrder ? 'Buy airtime again' : 'Buy data again'}
            </button>
          </div>
        </section>;
      })() : page === 'home' ? <>
      <h2 className="greeting">{greetingName ? `Welcome, ${greetingName}` : 'Welcome'}</h2>
      <section className="balance"><div><span className="muted">Available wallet balance</span><strong>{naira(wallet?.balance_kobo ?? 0)}</strong></div><span className="walletIcon">₦</span></section>
      <div className="quick-actions">
        <button type="button" className="secondary" onClick={() => { setPage('transfer'); setMessage(''); }}>↗ Transfer to user</button>
        <button type="button" className="secondary" onClick={() => { setPage('bills'); setMessage(''); }}>⚡ Pay NEPA bill</button>
      </div>
      <PWAInstallButton variant="compact" />
      <section className="panel"><h2>Fund your wallet</h2><p className="muted">Secure payment powered by Paystack.</p>
        <form className="stack" onSubmit={fundWallet}><label>Amount (₦)<input type="number" min="100" max="50000" step="1" value={amount} onChange={e => setAmount(e.target.value)} placeholder="e.g. 1000" required /></label>
          {!session.user.email && <label>Email for Paystack receipt<input type="email" value={checkoutEmail} onChange={e => setCheckoutEmail(e.target.value)} required /></label>}
          <button className="primary" disabled={busy}>{busy ? 'Starting secure checkout…' : 'Continue to Paystack'}</button></form>
      </section>
      <section className="panel"><div className="row"><div><h2>Recent orders</h2></div><button className="quiet" onClick={() => void refresh()}>Refresh</button></div>
        {orders.length === 0 ? <p className="empty">No wallet orders yet.</p> : <div className="orders">{orders.map(order => {
          const isTransfer = order.type === 'transfer' || order.reference.startsWith('ftx_');
          const summary = isTransfer
            ? [order.direction === 'received' ? 'Received from' : 'Sent to', order.counterparty, order.note].filter(Boolean).join(' · ')
            : [order.network, order.plan_name, order.phone].filter(Boolean).join(' · ');
          const displayAmount = isTransfer ? `${order.direction === 'received' ? '+' : '-'}${naira(order.amount_kobo)}` : naira(order.amount_kobo);
          return <button type="button" className="order order-button" key={order.id} onClick={() => { setReceiptOrder(order); setMessage(''); }}><div><strong>{displayAmount}</strong>{summary && <small>{summary}</small>}<small>{new Date(order.created_at).toLocaleString()}</small><code>{order.reference}</code></div><span className={`status ${order.status === 'refunded' ? 'failed' : order.status}`}>{order.status}</span></button>;
        })}</div>}
      </section>
      </> : page === 'data' ? <>
        <section className="panel">
          <h2>Buy data</h2>
          <p className="muted">Choose a network and plan. The price shown is the exact wallet debit.</p>
          <form className="stack" onSubmit={buyData}>
            <label>Network
              <select value={dataNetwork} onChange={e => { const network = e.target.value; setDataNetwork(network); void loadDataPlans(network); }} disabled={dataLoading}>
                <option value="MTN">MTN</option>
                <option value="GLO">GLO</option>
                <option value="9MOBILE">9Mobile</option>
                <option value="AIRTEL">Airtel</option>
              </select>
            </label>
            <div className="row">
              <button type="button" className="secondary" onClick={() => void loadDataPlans(dataNetwork)} disabled={dataLoading || busy}>
                {dataLoading ? 'Loading plans…' : 'Refresh plans'}
              </button>
            </div>
            <label>Plan
              <select value={dataPlanCode} onChange={e => setDataPlanCode(e.target.value)} disabled={dataLoading || dataPlans.length === 0}>
                <option value="">Choose a data plan</option>
                {dataPlans.map(plan => <option key={`${plan.network}-${plan.planCode}`} value={plan.planCode}>
                  {plan.name} — {naira(plan.sellingPriceKobo)}
                </option>)}
              </select>
            </label>
            <label>Phone number
              <input value={dataPhone} onChange={e => setDataPhone(e.target.value)} placeholder="08012345678" type="tel" inputMode="tel" required />
            </label>
            <button className="primary" disabled={busy || dataLoading || !dataPlanCode}>
              {busy ? 'Processing purchase…' : 'Buy data'}
            </button>
          </form>
        </section>
      </> : page === 'airtime' ? <>
        <section className="panel">
          <h2>Buy airtime</h2>
          <p className="muted">Choose a network and enter the amount (₦50 – ₦50,000).</p>
          <form className="stack" onSubmit={buyAirtime}>
            <label>Network
              <select value={airtimeNetwork} onChange={e => setAirtimeNetwork(e.target.value)} disabled={busy}>
                <option value="MTN">MTN</option>
                <option value="GLO">GLO</option>
                <option value="9MOBILE">9Mobile</option>
                <option value="AIRTEL">Airtel</option>
              </select>
            </label>
            <label>Amount (₦)
              <input type="number" min="50" max="50000" step="1" value={airtimeAmount} onChange={e => setAirtimeAmount(e.target.value)} placeholder="e.g. 500" inputMode="numeric" required />
            </label>
            <label>Phone number
              <input value={airtimePhone} onChange={e => setAirtimePhone(e.target.value)} placeholder="08012345678" type="tel" inputMode="tel" required />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? 'Processing purchase…' : 'Buy airtime'}
            </button>
          </form>
        </section>
      </> : page === 'bills' ? <>
        <section className="panel">
          <h2>Pay electricity bill</h2>
          <p className="muted">Pay prepaid or postpaid NEPA/DISCO bills (₦1,000 – ₦500,000). Verify your meter first before paying.</p>
          <form className="stack" onSubmit={payElectricity}>
            <label>Electricity provider
              <select
                value={billDisco}
                onChange={e => { setBillDisco(e.target.value); setBillCustomerName(''); setVerifiedMeterKey(''); }}
                disabled={busy || billVerifying}
              >
                {ELECTRICITY_DISCOS.map(disco => <option key={disco.code} value={disco.code}>{disco.name}</option>)}
              </select>
            </label>
            <label>Meter type
              <select
                value={billMeterType}
                onChange={e => { setBillMeterType(e.target.value === '02' ? '02' : '01'); setBillCustomerName(''); setVerifiedMeterKey(''); }}
                disabled={busy || billVerifying}
              >
                <option value="01">Prepaid</option>
                <option value="02">Postpaid</option>
              </select>
            </label>
            <label>Meter number
              <input
                value={billMeterNo}
                onChange={e => { setBillMeterNo(e.target.value.replace(/\D/g, '').slice(0, 20)); setBillCustomerName(''); setVerifiedMeterKey(''); }}
                placeholder="e.g. 12345678901"
                inputMode="numeric"
                required
              />
            </label>
            <div className="row">
              <button
                type="button"
                className="secondary"
                onClick={() => void verifyElectricityMeter()}
                disabled={busy || billVerifying || billMeterNo.replace(/\D/g, '').length < 6}
              >
                {billVerifying ? 'Verifying meter…' : 'Verify meter'}
              </button>
            </div>
            {billCustomerName && verifiedMeterKey === `${billDisco}:${billMeterType}:${billMeterNo.replace(/\D/g, '')}` && (
              <div className="verified-box" role="status">
                <small>Verified customer name</small>
                <strong>{billCustomerName}</strong>
              </div>
            )}
            <label>Amount (₦)
              <input
                type="number"
                min="1000"
                max="500000"
                step="1"
                value={billAmount}
                onChange={e => setBillAmount(e.target.value)}
                placeholder="e.g. 2000"
                inputMode="numeric"
                required
              />
            </label>
            <label>Phone number
              <input
                value={billPhone}
                onChange={e => setBillPhone(e.target.value)}
                placeholder="08012345678"
                type="tel"
                inputMode="tel"
                required
              />
            </label>
            <button
              className="primary"
              disabled={busy || billVerifying || !billCustomerName || verifiedMeterKey !== `${billDisco}:${billMeterType}:${billMeterNo.replace(/\D/g, '')}`}
            >
              {busy ? 'Processing payment…' : 'Pay electricity bill'}
            </button>
          </form>
        </section>
      </> : page === 'transfer' ? <>
        <section className="panel">
          <div className="row">
            <div>
              <h2>Transfer to user</h2>
              <p className="muted">Send money instantly to another FlexTopUp wallet (₦50 – ₦500,000, free).</p>
            </div>
            <button type="button" className="quiet" onClick={() => { setPage('home'); setMessage(''); }}>Back</button>
          </div>
          <form className="stack" onSubmit={sendTransfer}>
            <label>Receiver email or phone number
              <input
                value={transferTarget}
                onChange={e => {
                  setTransferTarget(e.target.value);
                  setTransferRecipientName('');
                  setTransferRecipientContact('');
                  setVerifiedTransferKey('');
                }}
                placeholder="friend@email.com or 08012345678"
                autoComplete="off"
                required
              />
            </label>
            <div className="row">
              <button
                type="button"
                className="secondary"
                onClick={() => void verifyTransferRecipient()}
                disabled={busy || transferVerifying || !transferTarget.trim()}
              >
                {transferVerifying ? 'Checking…' : 'Verify receiver'}
              </button>
            </div>
            {transferRecipientName && verifiedTransferKey === transferTarget.trim().toLowerCase() && (
              <div className="verified-box" role="status">
                <small>Verified FlexTopUp receiver</small>
                <strong>{transferRecipientName}</strong>
                {transferRecipientContact && <small>{transferRecipientContact}</small>}
              </div>
            )}
            <label>Amount (₦)
              <input
                type="number"
                min="50"
                max="500000"
                step="1"
                value={transferAmount}
                onChange={e => setTransferAmount(e.target.value)}
                placeholder="e.g. 1000"
                inputMode="numeric"
                required
              />
            </label>
            <label>Note (optional)
              <input
                value={transferNote}
                onChange={e => setTransferNote(e.target.value.slice(0, 120))}
                placeholder="e.g. For data"
                maxLength={120}
              />
            </label>
            <button
              className="primary"
              disabled={busy || transferVerifying || !transferRecipientName || verifiedTransferKey !== transferTarget.trim().toLowerCase()}
            >
              {busy ? 'Sending transfer…' : 'Send money'}
            </button>
          </form>
        </section>
      </> : page === 'settings' ? <>
        <section className="panel">
          <h2>Account settings</h2>
          <p className="muted">Manage your profile and sign-in details.</p>
          <form className="stack" onSubmit={saveName}>
            <label>Full name<input value={newName || String(session.user.user_metadata?.display_name ?? '')} onChange={e => setNewName(e.target.value)} autoComplete="name" required /></label>
            <label>Email address<input value={session.user.email ?? 'Phone sign-in account'} readOnly /></label>
            {session.user.phone && <label>Phone number<input value={session.user.phone} readOnly /></label>}
            <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save name'}</button>
          </form>
        </section>
        <section className="panel">
          <h2>Fingerprint / passkey sign-in</h2>
          <p className="muted">Add a passkey to sign in using your device’s fingerprint, face recognition, PIN, or security key. What appears depends on your device.</p>
          <button className="primary passkey-add" onClick={() => void registerPasskey()} disabled={busy || !passkeyAvailable()}>
            {busy ? 'Please wait…' : 'Add a passkey'}
          </button>
          {!passkeyAvailable() && <p className="footnote">Passkeys need a supported browser over HTTPS.</p>}
          {passkeys.length > 0 && <div className="passkey-list">
            {passkeys.map(passkey => <div className="passkey-item" key={passkey.id}>
              <span><strong>{passkey.friendly_name || 'Passkey'}</strong><small>Added {new Date(passkey.created_at).toLocaleDateString()}</small></span>
              <button className="quiet" onClick={() => void removePasskey(passkey.id)} disabled={busy}>Remove</button>
            </div>)}
          </div>}
        </section>
        <section className="panel">
          <h2>Change password</h2>
          <p className="muted">Choose a new six-digit numeric password.</p>
          <form className="stack" onSubmit={changePassword}>
            <label>New 6-digit password<input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
            <label>Confirm new password<input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
            <button className="primary" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
          </form>
        </section>
        <section className="panel">
          <h2>Install app on phone</h2>
          <p className="muted">Keep FlexTopUp on your home screen for faster access.</p>
          <PWAInstallButton variant="card" showFallback />
        </section>
        <section className="panel">
          <h2>Sign out</h2>
          <p className="muted">Sign out of your FlexTopUp account on this device.</p>
          <button type="button" className="secondary passkey-add" onClick={() => void signOut()}>Sign out</button>
        </section>
      </> : <>
        <section className="panel">
          <h2>Customer service</h2>
          <p className="muted">Need help with your account or a payment? Contact our support team.</p>
          <div className="support-links">
            <a className="support-link" href="tel:07078269788"><strong>Call us</strong><span>07078269788</span></a>
            <a className="support-link" href="https://wa.me/2347078269788" target="_blank" rel="noreferrer"><strong>WhatsApp</strong><span>Chat with support</span></a>
            <a className="support-link" href="mailto:flextopup2@gmail.com"><strong>Email</strong><span>flextopup2@gmail.com</span></a>
          </div>
          <p className="footnote">For payment questions, include your Paystack payment reference. Never share your password or verification code with anyone.</p>
        </section>
      </>}
      <nav className="app-nav" aria-label="Main navigation">
        <button className={!receiptOrder && !showNotifications && page === 'home' ? 'active' : ''} onClick={() => { setShowNotifications(false); setReceiptOrder(null); setPage('home'); setMessage(''); }}>Home</button>
        <button className={!receiptOrder && !showNotifications && page === 'data' ? 'active' : ''} onClick={() => { setShowNotifications(false); setReceiptOrder(null); setPage('data'); setMessage(''); if (dataPlans.length === 0) void loadDataPlans(dataNetwork); }}>Data</button>
        <button className={!receiptOrder && !showNotifications && page === 'airtime' ? 'active' : ''} onClick={() => { setShowNotifications(false); setReceiptOrder(null); setPage('airtime'); setMessage(''); }}>Airtime</button>
        <button className={!receiptOrder && !showNotifications && page === 'bills' ? 'active' : ''} onClick={() => { setShowNotifications(false); setReceiptOrder(null); setPage('bills'); setMessage(''); }}>Bills</button>
        <button className={!receiptOrder && !showNotifications && page === 'settings' ? 'active' : ''} onClick={() => { setShowNotifications(false); setReceiptOrder(null); setPage('settings'); setMessage(''); void refreshPasskeys().catch(error => setMessage(error instanceof Error ? error.message : 'Could not load passkeys.')); }}>Settings</button>
        <button className={!receiptOrder && !showNotifications && page === 'support' ? 'active' : ''} onClick={() => { setShowNotifications(false); setReceiptOrder(null); setPage('support'); setMessage(''); }}>Support</button>
      </nav>
    </>}
  </main>;
}
