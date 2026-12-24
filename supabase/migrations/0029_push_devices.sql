-- ============================================================
-- ClipForge — browsers that asked for "your clips are ready" alerts
--
-- One row per browser, written by backend/src/routes/alerts.js and read by
-- worker/src/lib/alerts.js. Run after 0025 (user ids are text).
-- ============================================================

create table if not exists public.push_devices (
  id         uuid primary key, -- made from the endpoint, so one browser is one row
  user_id    text not null references public.profiles (id) on delete cascade,
  endpoint   text not null,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_devices_user_id_idx on public.push_devices (user_id);

-- No policies: only the service role reads or writes this.
alter table public.push_devices enable row level security;
revoke all on table public.push_devices from anon, authenticated;
