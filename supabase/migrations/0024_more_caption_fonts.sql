-- ============================================================
-- ClipForge — 16 more caption / text-overlay fonts (32 total)
-- Run in Supabase Dashboard → SQL Editor (or `supabase db push`).
-- Kanit, Prompt and Mitr cover Thai as well as Latin.
-- ============================================================

alter table public.clips drop constraint if exists clips_caption_font_check;
alter table public.clips
  add constraint clips_caption_font_check
  check (caption_font in ('anton', 'bebas-neue', 'archivo-black', 'poppins', 'bangers', 'luckiest-guy', 'titan-one', 'russo-one', 'righteous', 'permanent-marker', 'lato', 'bungee', 'alfa-slab-one', 'black-ops-one', 'pacifico', 'lobster', 'kanit', 'prompt', 'mitr', 'lilita-one', 'chewy', 'staatliches', 'rubik-mono-one', 'passion-one', 'dela-gothic-one', 'sigmar-one', 'abril-fatface', 'shrikhand', 'press-start-2p', 'monoton', 'caveat-brush', 'special-elite'));

