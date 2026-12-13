/**
 * Niche-aware viral pattern library for Clip Intelligence.
 *
 * What this is: the structural formats that repeatedly carry talking-head
 * clips on TikTok / Reels / Shorts, grouped by niche. It is NOT live trend
 * data — sounds, dances and visual memes don't transfer to clips cut from a
 * long video. What transfers is structure: how the first line opens, what
 * the clip promises, and how it pays off. Those change slowly, so a curated
 * library beats scraping. Retune it from intel_json once real post
 * performance comes back.
 *
 * How it is used (clipIntel.js):
 *   1. detectNiche() scores the transcript against every niche lexicon and
 *      picks a primary (and maybe secondary) niche. A project-level niche
 *      override wins over detection.
 *   2. The finder sees the niche's formats so recall targets them.
 *   3. The judge returns matched_patterns ids per candidate.
 *   4. Code only pays the pattern bonus when the pattern's own signal is
 *      present in the clip's kept text (or in its first words, for hook
 *      patterns) — the model cannot farm the bonus by claiming a match.
 *
 * Pattern fields:
 *   id      stable key (stored in intel_json.matched_patterns — never rename)
 *   name    short label
 *   cue     one line for the model: what the format looks like in a transcript
 *   signal  optional regex verified in code; no signal = judge's word only
 *   where   "hook" → signal must be in the first ~3 s; "clip" → anywhere kept
 */

const P = (id, name, cue, signal = null, where = "clip") => ({ id, name, cue, signal, where });

// Numbers as speech-to-text writes them: digits ("40,000", "$500") or words
// ("forty thousand"). "one" is left out on purpose — "one day" is not a
// number reveal.
const NUM = String.raw`(?:\d[\d,.]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)`;
const re = (src) => new RegExp(src, "i");

// Formats that work in every niche.
const UNIVERSAL = [
  P("contrarian_open", "Contrarian opener",
    "opens by contradicting what most people believe ('most people think X — they're wrong')",
    /\b(most people|everyone (thinks|says|believes)|you('ve| have) been told|unpopular opinion|hot take|i disagree|that'?s a lie|that'?s a myth|is a myth|wrong about|overrated|underrated)\b/i, "hook"),
  P("open_loop_story", "Open-loop story",
    "starts mid-story with a question the viewer needs answered, resolves it at the end",
    /\b(so (one day|this one time|i was)|this one time|the day (i|my|we)|i'?ll never forget|true story|turns out|turned out|plot twist|until (i|he|she|they)|and then (he|she|they|i))\b/i),
  P("confession", "Confession",
    "the speaker admits something risky or embarrassing in the first line",
    /\b(i lied|i cheated|i got fired|i was wrong|i failed|i quit|i'?ve never told|honestly i|i have to admit|confession|i regret|biggest mistake)\b/i, "hook"),
  P("number_reveal", "Specific number",
    "a concrete number, price, age or timeframe the viewer can't ignore ('$40k in 3 months')",
    re(String.raw`(\$\s?\d|\b${NUM}(\s(hundred|thousand|million|billion))?\s?(k|grand|thousand|million|billion|dollars|bucks|percent|%|years?|months?|weeks?|days?|hours?|pounds|lbs|kg)\b)`)),
  P("list_promise", "List promise",
    "promises a short countable list up front ('three things', 'the one rule') and delivers each item",
    /\b(three|3|two|2|four|4|five|5|the one|one (thing|rule|mistake|reason))\s+(things|rules|mistakes|reasons|signs|ways|steps|tips|habits|lessons|questions|thing|rule|mistake|reason|sign|way|step|tip|habit|lesson)\b/i, "hook"),
];

export const NICHES = {
  podcast: {
    label: "Podcast / interview",
    lex: /\b(the guest|our guest|on the show|on the pod|this podcast|the podcast|episode|joined (us|me)|welcome to the|back on the show|my question|follow[- ]up|you said earlier)\b/i,
    note: "Podcast/interview: the strongest clips are exchanges — keep the question AND the answer. A guest pushing back on the host, or the host's disbelief at an answer, is a stand-off hook. Sponsor reads and 'where can people find you' are hard rejects.",
    patterns: [
      P("hot_seat_question", "Hot-seat question",
        "host asks a blunt personal question and the guest answers honestly (keep both)",
        /\b(be honest|how much (do|did) you (make|earn)|have you ever|would you ever|what'?s the worst|what do you regret|why did you)\b/i),
      P("guest_pushback", "Pushback / disagreement",
        "the two speakers disagree on air — tension between speakers is the hook",
        /\b(no no|i disagree|that'?s not true|come on|you'?re wrong|hold on|wait wait|are you serious|i don'?t buy (it|that))\b/i),
      P("insider_story", "Insider story",
        "guest tells a behind-the-scenes story only they could know, with a named person or place",
        /\b(behind the scenes|nobody knows|no one knows|never told|off camera|in the room|the real reason|what really happened)\b/i),
    ],
  },
  business: {
    label: "Business / entrepreneurship",
    lex: /\b(revenue|startup|founder|business|customers?|clients?|profit|margin|sales|marketing|investors?|funding|valuation|agency|scale|ceo|employees|hire|hiring|brand|product)\b/i,
    note: "Business: specific numbers (revenue, margins, timeframes) and the moment a decision went wrong or right carry these clips. Vague 'mindset' talk without a concrete example is weak.",
    patterns: [
      P("revenue_reveal", "Revenue / result reveal",
        "states a concrete business result with numbers ('we went from 0 to $2M in 18 months')",
        re(String.raw`(\$\s?\d|\b${NUM}(\s(hundred|thousand))?\s?(k|thousand|million|billion|grand|dollars)\b|\b(revenue|profit|made|making|sold|raised)\b.*\b${NUM}\b)`)),
      P("costly_mistake", "Costly mistake",
        "founder explains a mistake that cost money, customers or the company — and the lesson",
        /\b(mistake|lost|cost (me|us)|almost (went bankrupt|died|lost)|bankrupt|went under|biggest regret|failed)\b/i),
      P("contrarian_playbook", "Contrarian playbook",
        "tells the viewer to do the opposite of standard business advice, with a reason",
        /\b(stop (doing|hiring|selling|posting)|don'?t (hire|raise|start|build)|never (hire|raise|take)|everyone tells you|common advice)\b/i, "hook"),
    ],
  },
  finance: {
    label: "Personal finance / investing",
    lex: /\b(money|invest|investing|stocks?|crypto|bitcoin|portfolio|savings?|salary|debt|credit card|mortgage|rent|budget|retire|retirement|401k|roth|index fund|interest rate|taxes|inflation|paycheck)\b/i,
    note: "Finance: the clip must name a number and a decision. 'Rich vs poor' comparisons, money mistakes and a math breakdown the viewer can apply are the formats; no clip should sound like financial advice without the reasoning shown.",
    patterns: [
      P("money_math", "Money math breakdown",
        "walks through a calculation the viewer can follow (salary, rent, compounding)",
        re(String.raw`\b(${NUM}\s?(percent|%)|per (month|year)|a (month|year)|compound|after tax|that'?s \$?\d|times ${NUM}|divided by)\b`)),
      P("rich_vs_poor", "Rich vs poor comparison",
        "contrasts how wealthy and broke people treat the same money decision",
        /\b(rich people|poor people|wealthy|millionaires?|broke people|middle class)\b/i),
      P("money_mistake", "Money mistake warning",
        "names a common money mistake and what it costs",
        /\b(biggest (money )?mistake|stop (buying|paying|spending)|waste of money|costing you|you'?re losing|never (buy|lease|finance))\b/i),
    ],
  },
  fitness: {
    label: "Fitness / health",
    lex: /\b(workout|gym|protein|calories|muscle|fat loss|lose weight|weight loss|reps?|sets|cardio|diet|squat|deadlift|bench|abs|fasting|steps|sleep|hormones?|supplements?|creatine)\b/i,
    note: "Fitness/health: myth-busting and 'you're doing it wrong' corrections dominate; a before/after or a specific protocol (sets, grams, minutes) is the payoff. Medical claims with no reasoning are weak and risky.",
    patterns: [
      P("myth_bust", "Myth bust",
        "names a popular fitness belief and explains why it's wrong",
        /\b(myth|doesn'?t work|isn'?t true|is a lie|you don'?t need|stop (doing|eating|taking)|the truth about|science says|studies show)\b/i),
      P("doing_it_wrong", "You're doing it wrong",
        "corrects a common form, diet or routine error and gives the fix",
        /\b(doing it wrong|most people (do|get)|common mistake|instead (do|try)|the right way|you should be)\b/i),
      P("transformation", "Transformation",
        "a concrete before/after: weight, strength or health change with a timeframe",
        re(String.raw`\b(lost ${NUM}|gained ${NUM}|in ${NUM} (days|weeks|months)|before and after|went from ${NUM}|used to (weigh|be))\b`)),
    ],
  },
  self_improvement: {
    label: "Self-improvement / mindset",
    lex: /\b(discipline|motivation|mindset|habits?|confidence|productivity|goals?|success|successful|purpose|anxiety|dopamine|focus|morning routine|comfort zone|growth|mental health)\b/i,
    note: "Self-improvement: abstract advice dies on TikTok. Winning clips pair a blunt rule with a personal story or a concrete example; quotable one-liners near the end drive saves.",
    patterns: [
      P("hard_truth", "Hard truth",
        "a blunt, uncomfortable statement aimed at the viewer ('nobody is coming to save you')",
        /\b(nobody (is coming|cares)|no one (is coming|cares)|the truth is|hard truth|harsh truth|you'?re not (lazy|broken)|you need to hear|stop waiting)\b/i, "hook"),
      P("rule_plus_story", "Rule + proof story",
        "states a life rule and backs it with a specific personal story",
        /\b(when i was|i used to|the day i|years ago|my (dad|mom|coach|mentor) (told|said))\b/i),
      P("quotable_line", "Quotable closer",
        "ends on a short, repeatable line the viewer would screenshot or stitch",
        null),
    ],
  },
  relationships: {
    label: "Relationships / dating",
    lex: /\b(girlfriend|boyfriend|wife|husband|dating|first date|relationship|marriage|married|divorce|breakup|broke up|my ex|partner|cheated|cheating|texting|red flags?|attraction|single)\b/i,
    note: "Relationships/dating: red-flag/green-flag calls, gender-war takes and 'what they really mean' translations drive comments. The clip must take a side; balanced 'it depends' answers are weak.",
    patterns: [
      P("red_flag", "Red flag / green flag",
        "calls out a specific behavior as a red or green flag",
        /\b(red flags?|green flags?|dealbreaker|deal breaker|warning sign|if (he|she|they) (does|says|texts))\b/i),
      P("gender_take", "Men vs women take",
        "a strong generalization about how men or women behave — comment bait",
        /\b(men (are|don'?t|always|never|want)|women (are|don'?t|always|never|want)|guys (are|don'?t)|girls (are|don'?t)|most (men|women))\b/i),
      P("relationship_story", "Relationship story",
        "a specific dating or marriage story with a twist (caught, proposed, dumped)",
        /\b(cheated|caught (him|her)|proposed|dumped|broke up|on our first date|my ex)\b/i),
    ],
  },
  comedy: {
    label: "Comedy / entertainment",
    lex: /\b(haha+|lol|lmao|\[laughs?\]|\[laughter\]|joke|funny|hilarious|crowd|bit|roast|prank)\b/i,
    note: "Comedy: the clip is the setup plus the laugh — cut right after the laugh lands. Inside jokes and callbacks to earlier material fail with strangers. Audible laughter is strong evidence; a laugh with no visible setup is not.",
    patterns: [
      P("setup_punchline", "Setup → punchline",
        "a tight setup and a punchline with audible laughter right after",
        /\b(haha+|lol|lmao|\[laughs?\]|\[laughter\])\b/i),
      P("absurd_story", "Absurd story escalation",
        "an everyday story that keeps escalating into something ridiculous",
        /\b(and then|out of nowhere|i swear|you won'?t believe|it gets worse|the craziest)\b/i),
      P("roast_moment", "Roast / comeback",
        "one speaker roasts another or lands a comeback",
        /\b(roast|you look like|that'?s why you|shut up|bro (really|said))\b/i),
    ],
  },
  true_crime: {
    label: "True crime / storytime",
    lex: /\b(murder|murdered|police|detective|investigation|suspect|victim|crime|killer|disappeared|missing|evidence|trial|convicted|scam|scammed|fraud|stalker)\b/i,
    note: "True crime/storytime: the open loop is everything — the first line must pose the mystery and the payoff must be the reveal. Clips that end before the reveal or start after it both fail.",
    patterns: [
      P("mystery_open", "Mystery opener",
        "opens on an unexplained event ('she walked out and was never seen again')",
        /\b(never (seen|heard) (again|from)|disappeared|vanished|no one knew|nobody knew|the only (clue|witness)|what they found)\b/i, "hook"),
      P("the_reveal", "The reveal",
        "lands the twist: who did it, what was found, how it ended",
        /\b(it was (him|her|them)|turns out|turned out|the (killer|scammer) was|they found|confessed|the truth (was|came out))\b/i),
    ],
  },
  tech: {
    label: "Tech / AI",
    lex: /\b(ai|chatgpt|openai|gpt|llm|model|app|software|code|coding|developer|engineer|iphone|android|apple|google|startup|tech|algorithm|automation|robot)\b/i,
    note: "Tech/AI: 'this changes everything' only works with a concrete demo or number; the strongest clips are a surprising capability, a warning, or a 'you're using it wrong' fix.",
    patterns: [
      P("capability_shock", "Capability shock",
        "describes something the tech can do that most viewers don't know",
        /\b(it can (now|actually)|most people don'?t know|nobody is talking about|you can (now|actually)|this (tool|app|ai) (can|just))\b/i),
      P("tech_warning", "Warning / prediction",
        "warns about jobs, privacy or a coming change, with a specific claim",
        /\b(replace|replaced|jobs|in (5|five|10|ten) years|by 20\d\d|dangerous|privacy|they'?re (tracking|listening)|scary)\b/i),
    ],
  },
  education: {
    label: "Education / science / history",
    lex: /\b(history|historical|science|scientists?|research|study|theory|universe|physics|biology|chemistry|brain|evolution|empire|war|ancient|century|psychology|by definition|the theorem|lecture)\b/i,
    note: "Education/science/history: lead with the surprising fact, not the setup. The payoff is the explanation or the corrected misconception; a concrete number or named example is the hook. Cut homework talk and slide references.",
    patterns: [
      P("did_you_know", "Surprising fact",
        "opens on a fact that sounds false but is true",
        /\b(did you know|most people don'?t know|believe it or not|surprisingly|it turns out|the reason (why|is))\b/i, "hook"),
      P("why_explainer", "Why explainer",
        "poses a 'why does X happen' question and answers it cleanly",
        /\b(why (do|does|did|is|are)|the reason|that'?s why|which is why|here'?s why)\b/i),
    ],
  },
  gaming: {
    label: "Gaming / streaming",
    lex: /\b(gameplay|level up|boss fight|respawn|loadout|fps|ranked|no scope|clutch|speedrun|controller|aimbot|spawn|lobby|raid|guild|mana|xp|streamer|gg)\b/i,
    note: "Gaming/streaming: mid-action starts are valid hooks; clarity means a stranger can follow the game state from the words alone; the payoff is the win, the fail, the rage or the comeback.",
    patterns: [
      P("clutch_or_fail", "Clutch / fail moment",
        "a high-stakes play that lands or collapses, with the reaction",
        /\b(clutch|no way|let'?s go|lets go|oh my god|i'?m dead|we lost|we won|one hp|last (second|one)|gg)\b/i),
      P("rage_reaction", "Rage / hype reaction",
        "the streamer's over-the-top reaction is the content",
        /\b(are you kidding|i can'?t believe|this game|what the hell|how did (he|that))\b/i),
    ],
  },
  faith: {
    label: "Faith / sermon",
    lex: /\b(scripture|the verse|praise|blessed|the lord|gospel|psalm|amen|testimony|faith in|church|pray|prayer|the bible|holy spirit)\b/i,
    note: "Faith/sermon: testimony and vulnerability lead; avoid doctrine stretches with no story; the payoff is the turn, the lesson or the resolution.",
    patterns: [
      P("testimony_turn", "Testimony turn",
        "a personal low point that turns around ('I was at rock bottom when…')",
        /\b(rock bottom|i was (lost|broken|addicted)|god (showed|told|spoke)|that'?s when|everything changed)\b/i),
      P("convicting_line", "Convicting line",
        "a short, direct line aimed at the listener's life",
        /\b(you (can'?t|won'?t|need to)|some of you|if you'?re (watching|listening)|stop (running|waiting))\b/i, "hook"),
    ],
  },
  food: {
    label: "Food / cooking",
    lex: /\b(recipe|cook|cooking|chef|kitchen|restaurant|taste|flavor|ingredients?|bake|baking|grill|sauce|salt|butter|oven|meal)\b/i,
    note: "Food/cooking: the payoff is the bite, the reveal or the result; a price, a hack or a 'stop doing this' correction is the hook. Long ingredient lists with no tension are weak.",
    patterns: [
      P("kitchen_hack", "Kitchen hack / correction",
        "a technique correction or shortcut most cooks don't use",
        /\b(stop (doing|using|putting)|the secret|the trick|most people|instead of|never (wash|put|use))\b/i),
      P("price_or_rating", "Price / verdict",
        "a price reveal or a blunt rating of a dish or restaurant",
        /(\$\s?\d|\b(out of (10|ten)|worth it|overrated|best i'?ve ever|worst)\b)/i),
    ],
  },
};

export const NICHE_KEYS = Object.keys(NICHES);

const GENERIC = {
  label: "General talking",
  note: "General talking content: judge by the standard rubric.",
  patterns: [],
};

// Minimum lexicon hits per 1,000 transcript words before a niche is trusted,
// plus an absolute floor so a short video with three stray words isn't
// labelled. [mine] — retune from diagnostics.niche.scores.
const MIN_HITS = 4;
const MIN_PER_1K = 2.0;
const SECONDARY_RATIO = 0.6;

/**
 * Score every niche against the transcript. `override` (a niche key from the
 * project) wins over detection; "auto"/unknown means detect.
 */
export function detectNiche(sentences, override = null) {
  const text = sentences.map((s) => s.text).join(" ").slice(0, 60_000);
  const wordCount = Math.max(1, text.split(/\s+/).length);
  const scores = {};
  for (const [key, def] of Object.entries(NICHES)) {
    const m = text.match(new RegExp(def.lex.source, "gi"));
    const hits = m ? m.length : 0;
    scores[key] = { hits, per1k: Math.round((hits / wordCount) * 10_000) / 10 };
  }
  const ranked = Object.entries(scores)
    .filter(([, s]) => s.hits >= MIN_HITS && s.per1k >= MIN_PER_1K)
    .sort((a, b) => b[1].per1k - a[1].per1k);

  const forced = override && NICHES[override] ? override : null;
  const primary = forced ?? ranked[0]?.[0] ?? "generic";
  const secondaryEntry = ranked.find(([k, s]) =>
    k !== primary && (forced ? true : s.per1k >= ranked[0][1].per1k * SECONDARY_RATIO));
  const secondary = secondaryEntry?.[0] ?? null;
  return { primary, secondary, forced: Boolean(forced), scores };
}

/** Prompt note + active pattern list for a detected niche. */
export function nicheProfile(niche) {
  const prim = NICHES[niche.primary] ?? GENERIC;
  const sec = niche.secondary ? NICHES[niche.secondary] : null;
  const patterns = [...prim.patterns, ...(sec ? sec.patterns : []), ...UNIVERSAL];
  const seen = new Set();
  const unique = patterns.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
  const note = sec
    ? `${prim.note} Secondary niche — ${sec.note}`
    : prim.note;
  return {
    key: niche.primary,
    label: prim.label,
    secondary: niche.secondary,
    note,
    patterns: unique,
  };
}

/** The pattern list as the model reads it (no regexes). */
export function patternsForPrompt(patterns) {
  return patterns.map((p) => ({ id: p.id, name: p.name, looks_like: p.cue }));
}

/**
 * Keep only claimed matches that code can verify. Patterns without a signal
 * are trusted (judge-only) but each verified pattern counts first, so a
 * judge-only claim never outranks a verified one when the bonus caps.
 */
export function verifyPatterns(claimed, patterns, { clipText, hookText }) {
  const byId = new Map(patterns.map((p) => [p.id, p]));
  const verified = [];
  const trusted = [];
  const rejected = [];
  for (const id of new Set((Array.isArray(claimed) ? claimed : []).map(String))) {
    const p = byId.get(id);
    if (!p) continue;
    if (!p.signal) { trusted.push(id); continue; }
    const hay = p.where === "hook" ? hookText : clipText;
    if (p.signal.test(hay ?? "")) verified.push(id);
    else rejected.push(id);
  }
  return { matched: [...verified, ...trusted], verified, trusted, rejected };
}
