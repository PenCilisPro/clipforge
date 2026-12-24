-- Speaker framing and the opening hook caption.
--
-- Only needed where the app runs on Supabase; Firestore has no columns to add.
-- Run it before deploying the code that writes these fields.
--   projects.video_reframe / show_hook  defaults chosen on the New Project page
--   clips.video_reframe                 null = follow the project's setting
--   clips.hook_caption                  null = the AI's first hook, '' = none
--   clips.hook_style                    {seconds, fade_in, fade_out, y}; null = defaults
--   clips.hook_auto_y                   where the last render placed it, for the editor
alter table public.projects
  add column if not exists video_reframe text not null default 'auto',
  add column if not exists show_hook     boolean not null default true;

alter table public.clips
  add column if not exists video_reframe text,
  add column if not exists hook_caption  text,
  add column if not exists hook_style    jsonb,
  add column if not exists hook_auto_y   numeric;
