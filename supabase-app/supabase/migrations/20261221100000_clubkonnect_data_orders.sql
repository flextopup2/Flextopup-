create table if not exists public.data_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reference text not null unique,
  network text not null,
  plan_code text not null,
  plan_name text not null,
  phone text not null,
  selling_kobo bigint not null check (selling_kobo > 0),
  cost_kobo bigint not null default 0,
  provider_reference text,
  provider_response jsonb,
  status text not null default 'pending' check (status in ('pending','successful','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.data_orders enable row level security;

drop policy if exists "Users can read own data orders" on public.data_orders;
create policy "Users can read own data orders" on public.data_orders
  for select to authenticated using (auth.uid() = user_id);

create or replace function public.purchase_data_order(
  p_user_id uuid,
  p_reference text,
  p_network text,
  p_plan_code text,
  p_plan_name text,
  p_phone text,
  p_selling_kobo bigint,
  p_cost_kobo bigint
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_balance bigint;
begin
  select balance_kobo into v_balance
  from public.wallets
  where user_id = p_user_id
  for update;

  if not found or v_balance < p_selling_kobo then return false; end if;

  insert into public.data_orders (
    user_id, reference, network, plan_code, plan_name, phone, selling_kobo, cost_kobo
  ) values (
    p_user_id, p_reference, p_network, p_plan_code, p_plan_name, p_phone, p_selling_kobo, p_cost_kobo
  );

  update public.wallets
  set balance_kobo = balance_kobo - p_selling_kobo, updated_at = now()
  where user_id = p_user_id;

  return true;
end;
$$;

create or replace function public.refund_data_order(p_user_id uuid, p_reference text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_order public.data_orders%rowtype;
begin
  select * into v_order
  from public.data_orders
  where reference = p_reference and user_id = p_user_id
  for update;

  if not found or v_order.status <> 'pending' then return false; end if;

  update public.wallets
  set balance_kobo = balance_kobo + v_order.selling_kobo, updated_at = now()
  where user_id = p_user_id;

  update public.data_orders
  set status = 'failed', updated_at = now()
  where id = v_order.id;

  return true;
end;
$$;

create or replace function public.complete_data_order(
  p_user_id uuid,
  p_reference text,
  p_provider_reference text,
  p_provider_response jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_order public.data_orders%rowtype;
begin
  select * into v_order
  from public.data_orders
  where reference = p_reference and user_id = p_user_id
  for update;

  if not found or v_order.status <> 'pending' then return v_order.status = 'successful'; end if;

  update public.data_orders
  set status = 'successful',
      provider_reference = p_provider_reference,
      provider_response = p_provider_response,
      updated_at = now()
  where id = v_order.id;

  return true;
end;
$$;

revoke all on function public.purchase_data_order(uuid,text,text,text,text,text,bigint,bigint) from public, anon, authenticated;
revoke all on function public.refund_data_order(uuid,text) from public, anon, authenticated;
revoke all on function public.complete_data_order(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.purchase_data_order(uuid,text,text,text,text,text,bigint,bigint) to service_role;
grant execute on function public.refund_data_order(uuid,text) to service_role;
grant execute on function public.complete_data_order(uuid,text,text,jsonb) to service_role;

grant usage on schema public to service_role;
grant select on public.data_orders to service_role;
grant insert, update on public.data_orders to service_role;
grant select, update on public.wallets to service_role;
