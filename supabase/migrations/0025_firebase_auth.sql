-- ============================================================
-- ClipForge — run the Postgres schema with Firebase Auth users
--
-- ClipForge signs people in with Firebase Auth, so user ids are Firebase
-- UIDs (28-character strings), not Supabase auth.users UUIDs. This
-- migration:
--   1. drops the foreign keys to auth.users and the auth.users trigger
--      (profiles are created by the backend on first sign-in);
--   2. turns every user id column into text;
--   3. rewrites the row policies to compare against the Firebase UID in
--      the token (auth.jwt() ->> 'sub'), as Supabase's Firebase Auth
--      third-party integration expects;
--   4. changes deduct_credits() to take a text user id.
--
-- Prerequisite in the Supabase dashboard: Authentication → Third-party
-- auth → Firebase, with the Firebase project id. Every Firebase user also
-- needs the custom claim role = "authenticated"; the backend sets it on
-- sign-in (backend/src/middleware/auth.js) and
-- backend/scripts/set-supabase-role-claims.mjs sets it for existing users.
--
-- Safe to run on an empty project after 0001–0024.
-- ============================================================

-- 1. No more auth.users trigger: Supabase Auth isn't used.
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user ();

-- 2a. Policies reference the columns whose type changes, so drop every
--     policy on the affected tables first (recreated in step 3).
do $$
declare
  r record;
begin
  for r in
    select policyname, tablename
      from pg_policies
     where schemaname = 'public'
       and tablename in ('profiles', 'projects', 'clips', 'jobs',
                         'scheduled_posts', 'social_connections',
                         'feedback', 'upgrade_requests')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end
$$;

-- 2b. Drop foreign keys that point at auth.users.
do $$
declare
  r record;
begin
  for r in
    select c.conname, t.relname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
     where c.contype = 'f'
       and n.nspname = 'public'
       and c.confrelid = 'auth.users'::regclass
  loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end
$$;

-- 2c. User ids become text. The ownership triggers from 0016 name these
--     columns, so they come off for the change and go back on after.
drop trigger if exists clips_owner_matches_project on public.clips;
drop trigger if exists scheduled_posts_own_clip on public.scheduled_posts;

alter table public.profiles           alter column id      type text using id::text;
alter table public.projects           alter column user_id type text using user_id::text;
alter table public.clips              alter column user_id type text using user_id::text;
alter table public.scheduled_posts    alter column user_id type text using user_id::text;
alter table public.social_connections alter column user_id type text using user_id::text;
alter table public.feedback           alter column user_id type text using user_id::text;
alter table public.upgrade_requests   alter column user_id type text using user_id::text;

create trigger clips_owner_matches_project
  before insert or update of project_id, user_id on public.clips
  for each row execute function public.enforce_clip_owner_matches_project ();
create trigger scheduled_posts_own_clip
  before insert or update of clip_id, user_id on public.scheduled_posts
  for each row execute function public.enforce_scheduled_post_own_clip ();

-- Profiles are now the parent of every user-owned row.
alter table public.projects           add constraint projects_user_fk
  foreign key (user_id) references public.profiles (id) on delete cascade;
alter table public.clips              add constraint clips_user_fk
  foreign key (user_id) references public.profiles (id) on delete cascade;
alter table public.scheduled_posts    add constraint scheduled_posts_user_fk
  foreign key (user_id) references public.profiles (id) on delete cascade;
alter table public.social_connections add constraint social_connections_user_fk
  foreign key (user_id) references public.profiles (id) on delete cascade;
alter table public.feedback           add constraint feedback_user_fk
  foreign key (user_id) references public.profiles (id) on delete cascade;
alter table public.upgrade_requests   add constraint upgrade_requests_user_fk
  foreign key (user_id) references public.profiles (id) on delete cascade;

-- 3. Row policies keyed on the Firebase UID. Writes from the browser stay
--    revoked by 0016 except the profile columns it grants; the backend and
--    worker use the service-role key and bypass these.
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.jwt () ->> 'sub') = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.jwt () ->> 'sub') = id);

create policy "projects_select_own" on public.projects
  for select to authenticated using ((select auth.jwt () ->> 'sub') = user_id);
create policy "clips_select_own" on public.clips
  for select to authenticated using ((select auth.jwt () ->> 'sub') = user_id);
create policy "jobs_select_own" on public.jobs
  for select to authenticated using (
    exists (
      select 1 from public.projects p
       where p.id = jobs.project_id
         and p.user_id = (select auth.jwt () ->> 'sub')
    )
  );
create policy "scheduled_posts_select_own" on public.scheduled_posts
  for select to authenticated using ((select auth.jwt () ->> 'sub') = user_id);
create policy "social_connections_select_own" on public.social_connections
  for select to authenticated using ((select auth.jwt () ->> 'sub') = user_id);

create policy "feedback_insert_own" on public.feedback
  for insert to authenticated with check ((select auth.jwt () ->> 'sub') = user_id);
create policy "feedback_select_own" on public.feedback
  for select to authenticated using ((select auth.jwt () ->> 'sub') = user_id);

create policy "upgrade_requests_select_own" on public.upgrade_requests
  for select to authenticated using ((select auth.jwt () ->> 'sub') = user_id);
create policy "upgrade_requests_insert_own" on public.upgrade_requests
  for insert to authenticated with check ((select auth.jwt () ->> 'sub') = user_id);

-- 4. Credits: same behaviour, text user id.
drop function if exists public.deduct_credits (uuid, integer);
create or replace function public.deduct_credits (p_user_id text, p_amount integer)
returns integer
language sql
as $$
  update public.profiles
     set credits_remaining = credits_remaining - p_amount
   where id = p_user_id
     and credits_remaining >= p_amount
  returning credits_remaining;
$$;
revoke execute on function public.deduct_credits (text, integer) from public, anon, authenticated;
