-- The video's spoken language, and keyword highlights + emoji in captions.
--
-- Only needed where the app runs on Supabase; Firestore has no columns to add.
-- Run it before deploying the code that writes these fields.
--   projects.language           'auto' or a language code picked on New Project
--   projects.caption_highlight  let the AI pick keywords to color
--   projects.caption_emoji      let the AI add emoji
--   clips.caption_marks         [{text, highlight, emoji}]; null = none picked yet
alter table public.projects
  add column if not exists language          text not null default 'auto',
  add column if not exists caption_highlight boolean not null default true,
  add column if not exists caption_emoji     boolean not null default true;

alter table public.clips
  add column if not exists caption_marks jsonb;
