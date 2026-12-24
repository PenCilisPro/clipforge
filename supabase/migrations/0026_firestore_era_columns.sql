-- ============================================================
-- ClipForge — columns the app started writing while it ran on Firestore
--
-- Firestore has no schema, so these were added in code only. The copy
-- script (backend/scripts/migrate-firestore-to-supabase.mjs) prints SQL
-- for any further field it finds in the data that isn't a column yet.
-- ============================================================

alter table public.clips
  add column if not exists intel_json          jsonb,
  add column if not exists render_id           text,
  add column if not exists render_provider     text,
  add column if not exists render_submitted_at timestamptz,
  add column if not exists segments            jsonb,
  add column if not exists stream_ready        boolean,
  add column if not exists stream_uid          text;

alter table public.profiles
  add column if not exists onboarding        jsonb,
  add column if not exists onboarding_status text;

alter table public.projects
  add column if not exists niche               text,
  add column if not exists rights_confirmed_at timestamptz,
  -- Bumped whenever one of the project's clips or jobs changes, so the
  -- project page's progress poll can answer from cache (routes/projects.js).
  add column if not exists activity_at         timestamptz;

-- The Firestore layer stamped updated_at on every write and the code reads
-- it (cache stamps, sorting). Give every table the column and the trigger.
do $$
declare
  t text;
begin
  foreach t in array array['profiles', 'projects', 'clips', 'jobs',
                           'scheduled_posts', 'social_connections',
                           'feedback', 'upgrade_requests']
  loop
    execute format(
      'alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format(
      'alter table public.%I add column if not exists created_at timestamptz not null default now()', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at ()',
      t || '_touch_updated_at', t);
  end loop;
end
$$;

create or replace function public.bump_project_activity ()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  pid uuid;
begin
  if tg_op = 'DELETE' then
    pid := old.project_id;
  else
    pid := new.project_id;
  end if;
  -- A row moved to another project changes both projects.
  if tg_op = 'UPDATE' and old.project_id is distinct from new.project_id
     and old.project_id is not null then
    update public.projects set activity_at = now () where id = old.project_id;
  end if;
  if pid is not null then
    update public.projects set activity_at = now () where id = pid;
  end if;
  return null;
end;
$$;

drop trigger if exists clips_bump_project_activity on public.clips;
create trigger clips_bump_project_activity
  after insert or update or delete on public.clips
  for each row execute function public.bump_project_activity ();

drop trigger if exists jobs_bump_project_activity on public.jobs;
create trigger jobs_bump_project_activity
  after insert or update or delete on public.jobs
  for each row execute function public.bump_project_activity ();

-- Sign-up and the welcome questions write these two straight from the
-- browser (auth-form.tsx, welcome-flow.tsx), next to the columns 0016
-- already grants.
grant update (onboarding, onboarding_status) on table public.profiles to authenticated;

-- Value lists (caption fonts, styles, niches, ...) grew in code while the
-- app ran on Firestore, and the API already checks them (zod enums in the
-- routes). Drop the list checks so data written under the newer lists
-- loads, rather than keeping a second copy of every list here.
do $$
declare
  r record;
begin
  for r in
    select c.conname, t.relname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
     where c.contype = 'c'
       and n.nspname = 'public'
       and pg_get_constraintdef(c.oid) ilike '%= ANY (ARRAY[%'
  loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end
$$;
