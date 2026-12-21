-- Allow trusted Edge Functions using the service role to create and finalize wallet orders.
grant usage on schema public to service_role;

grant select, insert, update on public.orders to service_role;
grant select, insert, update on public.wallets to service_role;
grant insert on public.transactions to service_role;

grant execute on function public.finalize_paystack_order(text) to service_role;
