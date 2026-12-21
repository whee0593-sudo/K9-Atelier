-- Merchant-owned requested rate. Live activation requires separately verified
-- card-network cost limits, disclosure and Stripe support; do not infer approval.
create table if not exists public.credit_card_surcharge_settings (
  id integer primary key check (id = 1),
  rate_basis_points integer not null default 300 check (rate_basis_points between 0 and 300),
  updated_at timestamptz not null default now()
);
alter table public.credit_card_surcharge_settings enable row level security;
revoke all on public.credit_card_surcharge_settings from public, anon, authenticated;
grant select, insert, update on public.credit_card_surcharge_settings to service_role;
insert into public.credit_card_surcharge_settings(id) values (1) on conflict (id) do nothing;
