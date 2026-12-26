-- Instant FlexTopUp wallet-to-wallet transfers. Run once in the Supabase SQL Editor.

create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  sender_name text,
  recipient_name text,
  recipient_contact text,
  amount_kobo bigint not null check (amount_kobo >= 5000 and amount_kobo <= 50000000),
  note text not null default '',
  status text not null default 'successful' check (status in ('successful')),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

alter table public.transfers enable row level security;

drop policy if exists "Users can read own transfers" on public.transfers;
create policy "Users can read own transfers" on public.transfers
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

revoke insert, update, delete on public.transfers from public, anon, authenticated;
grant select on public.transfers to authenticated;

create or replace function public.normalize_ng_phone(p_input text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_digits text := regexp_replace(coalesce(p_input, ''), '\D', '', 'g');
begin
  if v_digits ~ '^0\d{10}$' then
    return '+234' || substring(v_digits from 2);
  elsif v_digits ~ '^234\d{10}$' then
    return '+' || v_digits;
  end if;
  return null;
end;
$$;

create or replace function public.mask_transfer_contact(p_email text, p_phone text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_local text;
  v_domain text;
begin
  if coalesce(p_email, '') <> '' then
    v_local := split_part(p_email, '@', 1);
    v_domain := split_part(p_email, '@', 2);
    if length(v_local) <= 2 then
      return left(v_local, 1) || '***@' || v_domain;
    end if;
    return left(v_local, 2) || '***@' || v_domain;
  elsif coalesce(p_phone, '') <> '' then
    return left(p_phone, 6) || '****' || right(p_phone, 3);
  end if;
  return 'FlexTopUp user';
end;
$$;

create or replace function public.lookup_transfer_recipient(p_identifier text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_caller uuid := auth.uid();
  v_clean text := lower(trim(coalesce(p_identifier, '')));
  v_phone text;
  v_user record;
  v_name text;
begin
  if v_caller is null then
    raise exception 'Sign in is required.';
  end if;
  if v_clean = '' then
    return jsonb_build_object('found', false, 'error', 'Enter the receiver email or phone number.');
  end if;

  if position('@' in v_clean) > 0 then
    select u.id, u.email, u.phone, p.display_name
      into v_user
      from auth.users u
      left join public.profiles p on p.id = u.id
     where lower(u.email) = v_clean
     limit 1;
  else
    v_phone := public.normalize_ng_phone(v_clean);
    if v_phone is null then
      return jsonb_build_object('found', false, 'error', 'Enter a valid email address or 11-digit Nigerian phone number.');
    end if;
    select u.id, u.email, u.phone, p.display_name
      into v_user
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.phone = v_phone
     limit 1;
  end if;

  if not found then
    return jsonb_build_object('found', false, 'error', 'No FlexTopUp account found with that email or phone number.');
  end if;
  if v_user.id = v_caller then
    return jsonb_build_object('found', false, 'error', 'You cannot transfer money to your own account.');
  end if;

  v_name := coalesce(nullif(trim(v_user.display_name), ''), split_part(coalesce(v_user.email, ''), '@', 1), 'FlexTopUp user');
  return jsonb_build_object(
    'found', true,
    'display_name', v_name,
    'masked_contact', public.mask_transfer_contact(v_user.email, v_user.phone)
  );
end;
$$;

create or replace function public.send_wallet_transfer(
  p_identifier text,
  p_amount_kobo bigint,
  p_note text default ''
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sender_id uuid := auth.uid();
  v_clean text := lower(trim(coalesce(p_identifier, '')));
  v_note text := left(trim(coalesce(p_note, '')), 120);
  v_phone text;
  v_sender record;
  v_recipient record;
  v_sender_balance bigint;
  v_ref text;
  v_sender_name text;
  v_recipient_name text;
  v_masked text;
  v_created timestamptz;
begin
  if v_sender_id is null then
    raise exception 'Sign in is required.';
  end if;
  if p_amount_kobo is null or p_amount_kobo < 5000 or p_amount_kobo > 50000000 then
    return jsonb_build_object('success', false, 'error', 'Enter an amount between ₦50 and ₦500,000.');
  end if;

  if position('@' in v_clean) > 0 then
    select u.id, u.email, u.phone, p.display_name
      into v_recipient
      from auth.users u
      left join public.profiles p on p.id = u.id
     where lower(u.email) = v_clean
     limit 1;
  else
    v_phone := public.normalize_ng_phone(v_clean);
    if v_phone is null then
      return jsonb_build_object('success', false, 'error', 'Enter a valid email address or 11-digit Nigerian phone number.');
    end if;
    select u.id, u.email, u.phone, p.display_name
      into v_recipient
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.phone = v_phone
     limit 1;
  end if;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Recipient account was not found.');
  end if;
  if v_recipient.id = v_sender_id then
    return jsonb_build_object('success', false, 'error', 'You cannot transfer money to your own account.');
  end if;

  select u.email, p.display_name
    into v_sender
    from auth.users u
    left join public.profiles p on p.id = u.id
   where u.id = v_sender_id;

  -- Ensure both wallet rows exist and lock in deterministic UUID order to prevent deadlocks.
  insert into public.wallets (user_id, balance_kobo) values (v_sender_id, 0) on conflict (user_id) do nothing;
  insert into public.wallets (user_id, balance_kobo) values (v_recipient.id, 0) on conflict (user_id) do nothing;

  perform 1 from public.wallets
   where user_id in (v_sender_id, v_recipient.id)
   order by user_id
   for update;

  select balance_kobo into v_sender_balance
    from public.wallets
   where user_id = v_sender_id;

  if v_sender_balance < p_amount_kobo then
    return jsonb_build_object('success', false, 'error', 'Insufficient balance');
  end if;

  v_sender_name := coalesce(nullif(trim(v_sender.display_name), ''), split_part(coalesce(v_sender.email, ''), '@', 1), 'FlexTopUp user');
  v_recipient_name := coalesce(nullif(trim(v_recipient.display_name), ''), split_part(coalesce(v_recipient.email, ''), '@', 1), 'FlexTopUp user');
  v_masked := public.mask_transfer_contact(v_recipient.email, v_recipient.phone);
  v_ref := 'ftx_' || replace(gen_random_uuid()::text, '-', '');

  update public.wallets
     set balance_kobo = balance_kobo - p_amount_kobo, updated_at = now()
   where user_id = v_sender_id;

  update public.wallets
     set balance_kobo = balance_kobo + p_amount_kobo, updated_at = now()
   where user_id = v_recipient.id;

  insert into public.transfers (
    reference, sender_id, recipient_id, sender_name, recipient_name, recipient_contact, amount_kobo, note
  ) values (
    v_ref, v_sender_id, v_recipient.id, v_sender_name, v_recipient_name, v_masked, p_amount_kobo, v_note
  ) returning created_at into v_created;

  return jsonb_build_object(
    'success', true,
    'reference', v_ref,
    'amount_kobo', p_amount_kobo,
    'balance_kobo', v_sender_balance - p_amount_kobo,
    'recipient_name', v_recipient_name,
    'recipient_contact', v_masked,
    'sender_name', v_sender_name,
    'note', v_note,
    'created_at', v_created
  );
end;
$$;

revoke all on function public.normalize_ng_phone(text) from public, anon, authenticated;
revoke all on function public.mask_transfer_contact(text, text) from public, anon, authenticated;
revoke all on function public.lookup_transfer_recipient(text) from public, anon;
revoke all on function public.send_wallet_transfer(text, bigint, text) from public, anon;
grant execute on function public.lookup_transfer_recipient(text) to authenticated;
grant execute on function public.send_wallet_transfer(text, bigint, text) to authenticated;
grant usage on schema public to authenticated;
