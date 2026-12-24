-- ============================================================
-- ClipForge — one charge per project, returned if it fails
--
-- Used by worker/src/lib/credits.js when the data is on Postgres. Run after
-- 0025 (user ids are text) and 0026.
-- ============================================================

-- When free transcription is used up, the job shows when it carries on.
alter table public.jobs
  add column if not exists waiting_until timestamptz;

create table if not exists public.credit_charges (
  project_id  uuid primary key,
  user_id     text not null references public.profiles (id) on delete cascade,
  credits     integer not null check (credits >= 0),
  charged_at  timestamptz not null default now(),
  refunded_at timestamptz
);
-- No policies: only the service role reads or writes this.
alter table public.credit_charges enable row level security;
revoke all on table public.credit_charges from anon, authenticated;

create or replace function public.charge_project (p_project_id uuid, p_user_id text, p_minutes integer)
returns integer
language plpgsql
set search_path = public
as $$
declare
  prof     public.profiles%rowtype;
  existing public.credit_charges%rowtype;
  balance  integer;
  taken    integer;
begin
  -- The profile row is the lock: two jobs of one user take turns.
  select * into prof from public.profiles where id = p_user_id for update;
  select * into existing from public.credit_charges where project_id = p_project_id for update;
  if existing.project_id is not null and existing.refunded_at is null then
    return existing.credits;
  end if;
  if prof.id is null then
    return 0;
  end if;

  balance := coalesce(prof.credits_remaining, 0);
  if prof.credits_refreshed_at is null or prof.credits_refreshed_at <= now() - interval '30 days' then
    select credits_per_month into balance
      from public.pricing_plans where plan_key = coalesce(prof.plan, 'free') limit 1;
    balance := coalesce(balance, 0);
    update public.profiles set credits_refreshed_at = now() where id = p_user_id;
  end if;

  taken := least(balance, greatest(p_minutes, 1));
  update public.profiles set credits_remaining = balance - taken where id = p_user_id;
  insert into public.credit_charges (project_id, user_id, credits)
  values (p_project_id, p_user_id, taken)
  on conflict (project_id) do update
    set user_id = excluded.user_id, credits = excluded.credits, charged_at = now(), refunded_at = null;
  return taken;
end;
$$;

create or replace function public.refund_project (p_project_id uuid)
returns integer
language plpgsql
set search_path = public
as $$
declare
  charge       public.credit_charges%rowtype;
  refreshed_at timestamptz;
  refilled     boolean;
begin
  -- Same lock order as charge_project (profile, then charge), so the two can't
  -- deadlock.
  select credits_refreshed_at into refreshed_at from public.profiles
   where id = (select user_id from public.credit_charges where project_id = p_project_id)
   for update;
  select * into charge from public.credit_charges where project_id = p_project_id for update;
  if charge.project_id is null then
    return 0;
  end if;
  -- A monthly refill since the charge has already made up for it.
  refilled := coalesce(refreshed_at > charge.charged_at, false);
  if charge.credits > 0 and charge.refunded_at is null then
    if not refilled then
      update public.profiles set credits_remaining = coalesce(credits_remaining, 0) + charge.credits
       where id = charge.user_id;
    end if;
    update public.credit_charges set refunded_at = now() where project_id = p_project_id;
  end if;
  return case when refilled then 0 else charge.credits end;
end;
$$;

revoke execute on function public.charge_project (uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.refund_project (uuid) from public, anon, authenticated;
grant execute on function public.charge_project (uuid, text, integer) to service_role;
grant execute on function public.refund_project (uuid) to service_role;
