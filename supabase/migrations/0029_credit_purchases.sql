-- ============================================================
-- ClipForge — credits bought through checkout
--
-- Used by backend/src/lib/credits.js and purchases.js when the data is on
-- Postgres. Run after 0025 (user ids are text). Doesn't need 0027 or 0028.
-- The rules are explained in those two files; keep them in step.
-- ============================================================

alter table public.profiles
  add column if not exists credits_purchased        numeric not null default 0 check (credits_purchased >= 0),
  add column if not exists credits_purchased_refill timestamptz;

-- One row per Stripe payment. No foreign key to profiles: the record of a sale
-- stays when an account is deleted.
create table if not exists public.credit_purchases (
  id            text primary key,
  user_id       text not null,
  credits       integer not null check (credits > 0),
  amount        bigint not null,
  currency      text not null,
  credits_owed  integer not null check (credits_owed >= 0),
  credits_given numeric not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists credit_purchases_user_idx on public.credit_purchases (user_id);
-- No policies: only the service role reads or writes this.
alter table public.credit_purchases enable row level security;
revoke all on table public.credit_purchases from anon, authenticated;

-- Refill the monthly credits when due and carry bought ones over. Returns the
-- balance, or null when there is no such account.
create or replace function public.settle_credits (p_user_id text, p_before_video boolean default false)
returns numeric
language plpgsql
set search_path = public
as $$
declare
  prof      public.profiles%rowtype;
  balance   numeric;
  purchased numeric;
  refilled  timestamptz;
  monthly   numeric;
  early     interval := interval '0';
begin
  select * into prof from public.profiles where id = p_user_id for update;
  if prof.id is null then
    return null;
  end if;

  balance  := coalesce(prof.credits_remaining, 0);
  refilled := prof.credits_refreshed_at;
  if prof.credits_purchased > 0 and refilled is distinct from prof.credits_purchased_refill then
    balance := balance + prof.credits_purchased;
  end if;
  purchased := least(prof.credits_purchased, balance);

  if p_before_video and prof.credits_purchased > 0 then
    early := interval '1 day';
  end if;
  if refilled is null or refilled <= now() - interval '30 days' + early then
    select credits_per_month into monthly
      from public.pricing_plans where plan_key = coalesce(prof.plan, 'free') limit 1;
    balance  := coalesce(monthly, 0) + purchased;
    refilled := now();
  end if;

  update public.profiles
     set credits_remaining = balance,
         credits_refreshed_at = refilled,
         credits_purchased = purchased,
         credits_purchased_refill = refilled
   where id = p_user_id;
  return balance;
end;
$$;

-- Move the difference between what a payment entitles the buyer to now
-- (p_owed) and what was done for it before. Returns the credits moved, or null
-- when there is no such account.
create or replace function public.apply_credit_payment (
  p_payment_id text, p_user_id text, p_credits integer, p_owed integer, p_amount bigint, p_currency text
)
returns numeric
language plpgsql
set search_path = public
as $$
declare
  rec       public.credit_purchases%rowtype;
  purchased numeric;
  moved     numeric;
begin
  -- The profile row is the lock, taken first as everywhere else.
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    return null;
  end if;
  select * into rec from public.credit_purchases where id = p_payment_id;
  if coalesce(rec.credits_owed, 0) = p_owed then
    return 0;
  end if;

  perform public.settle_credits(p_user_id);
  if p_owed > coalesce(rec.credits_owed, 0) then
    moved := greatest(0, p_owed - coalesce(rec.credits_given, 0));
  else
    select credits_purchased into purchased from public.profiles where id = p_user_id;
    moved := -least(rec.credits_owed - p_owed, purchased);
  end if;

  update public.profiles
     set credits_remaining = credits_remaining + moved,
         credits_purchased = credits_purchased + moved
   where id = p_user_id;
  insert into public.credit_purchases (id, user_id, credits, amount, currency, credits_owed, credits_given)
  values (p_payment_id, p_user_id, p_credits, p_amount, p_currency, p_owed, moved)
  on conflict (id) do update
    set credits_owed = excluded.credits_owed,
        credits_given = public.credit_purchases.credits_given + moved,
        updated_at = now();
  return moved;
end;
$$;

revoke execute on function public.settle_credits (text, boolean) from public, anon, authenticated;
revoke execute on function public.apply_credit_payment (text, text, integer, integer, bigint, text) from public, anon, authenticated;
grant execute on function public.settle_credits (text, boolean) to service_role;
grant execute on function public.apply_credit_payment (text, text, integer, integer, bigint, text) to service_role;
