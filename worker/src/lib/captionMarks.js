import { cleanMarks, countWords, joinWords, matchMarks, splitWords } from "./captionText.js";
import { chatComplete } from "./zai.js";

/**
 * Picks the keywords to color and the emoji to show in each clip's captions
 * (clips.caption_marks). One AI call covers several clips, and a failed call
 * only means plain captions, never a failed clip.
 */

const CLIPS_PER_CALL = 5;

const SYSTEM_PROMPT = `You style captions for short vertical videos. For each clip you get the words as they appear on screen. Pick the few words a viewer's eye should jump to, and an emoji where it adds something.

RULES
- Copy "text" exactly from the clip: one word, or a phrase of up to 3 words that belong together (a name, an amount).
- Pick what carries the meaning: numbers and money, names, strong verbs, the surprise, the payoff. Never filler, pronouns or connecting words.
- About one pick for every 8 words, at most 10 per clip. Spread them out.
- "emoji" is ONE emoji that shows the thing itself (money 💰, phone 📱, trophy 🏆), or null. At most one pick in three gets an emoji. When unsure, null.
- No emoji on anything sad, violent, medical or political, and no flags unless the clip is about that country.

Return ONLY this JSON:
{"clips": [{"id": 1, "picks": [{"text": "exact words", "emoji": null}]}]}`;

function parse(content) {
  const cleaned = String(content ?? "").replace(/```(?:json)?/gi, "");
  const from = cleaned.indexOf("{");
  if (from === -1) throw new Error("no JSON in the answer");
  const { clips } = JSON.parse(cleaned.slice(from, cleaned.lastIndexOf("}") + 1));
  return new Map((Array.isArray(clips) ? clips : []).map((c) => [Number(c?.id), c?.picks]));
}

/** Keep the picks that really occur in the clip, within the limits the prompt sets. */
export function checkPicks(picks, words, { highlight = true, emoji = true } = {}) {
  const marks = cleanMarks(
    (Array.isArray(picks) ? picks : [])
      .filter((p) => countWords(p?.text) <= 6) // Thai: up to 3 words is about 6 dictionary words
      .map((p) => ({ text: p.text, highlight, emoji: emoji ? p.emoji : null }))
  );
  const found = new Set(matchMarks(words, marks).filter(Boolean).map((h) => h.mark));
  return marks.filter((m) => found.has(m)).slice(0, 10);
}

/**
 * @param clips [{ text }] the words each clip says
 * @returns one marks list per clip; null where nothing could be picked
 */
export async function planCaptionMarks(clips, { highlight = true, emoji = true, log = () => {} } = {}) {
  const out = clips.map(() => null);
  if (!highlight && !emoji) return out;
  for (let at = 0; at < clips.length; at += CLIPS_PER_CALL) {
    const batch = clips.slice(at, at + CLIPS_PER_CALL);
    try {
      const request = JSON.stringify({ clips: batch.map((c, i) => ({ id: i + 1, words: c.text.slice(0, 4000) })) });
      const picks = parse(await chatComplete(SYSTEM_PROMPT, request, { timeoutMs: 60_000, temperature: 0.2, maxTokens: 3000 }));
      batch.forEach((c, i) => {
        if (picks.has(i + 1)) out[at + i] = checkPicks(picks.get(i + 1), splitWords(c.text), { highlight, emoji });
      });
    } catch (err) {
      log(`Keyword picks failed for clips ${at + 1}-${at + batch.length}, their captions stay plain: ${err.message}`);
    }
  }
  return out;
}

/** The words a clip says, once its cuts are taken out. */
export function spokenText(transcriptJson, start, end, segments) {
  const ranges = segments?.length ? segments : [{ start, end }];
  return joinWords(
    (transcriptJson?.words ?? [])
      .filter((w) => {
        const middle = (Number(w.start) + Number(w.end)) / 2;
        return ranges.some((r) => middle >= r.start && middle <= r.end);
      })
      .map((w) => w.word)
  );
}
