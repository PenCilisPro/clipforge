import PDFDocument from "pdfkit";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { fileURLToPath } from "node:url";

/**
 * Transcript export — turns projects.transcript_json into downloadable
 * Markdown / PDF / DOCX files. Pure (no Supabase/Express) so it can be
 * unit-tested without any environment.
 *
 * Paragraphs are rebuilt from the word-level timings: a new paragraph starts
 * after a >= 3 s pause or ~60 words, and each carries an [m:ss] timestamp.
 */

const PARAGRAPH_GAP_SECONDS = 3;
const PARAGRAPH_MAX_WORDS = 60;

// Thai and its neighbours put no space between words. A word that ends a phrase
// carries that space itself (worker/src/lib/captionText.js).
const UNSPACED_END = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u;
const UNSPACED_START = new RegExp(`^${UNSPACED_END.source.slice(0, -1)}`, "u");

/** Group word-level timings into readable paragraphs. */
export function groupParagraphs(transcriptJson) {
  const words = Array.isArray(transcriptJson?.words) ? transcriptJson.words : [];
  const paragraphs = [];
  let current = null;

  const push = () => {
    if (current && current.text.trim()) paragraphs.push({ ...current, text: current.text.trim() });
    current = null;
  };

  for (const w of words) {
    const start = Number(w.start);
    const end = Number(w.end);
    const text = String(w.word ?? "").trimStart();
    if (!Number.isFinite(start) || !text) continue;
    const gap = current ? start - current.end : 0;
    if (!current || gap >= PARAGRAPH_GAP_SECONDS || current.wordCount >= PARAGRAPH_MAX_WORDS) {
      push();
      current = { start, end, text, wordCount: 0 };
    } else {
      current.end = end;
      const glued = /\s$/.test(current.text) || (UNSPACED_END.test(current.text) && UNSPACED_START.test(text));
      current.text += glued ? text : ` ${text}`;
    }
    current.wordCount += 1;
  }
  push();

  // Fallback: no word timings (shouldn't happen) — one big paragraph.
  if (paragraphs.length === 0 && transcriptJson?.transcript) {
    return [{ start: 0, end: 0, text: String(transcriptJson.transcript), wordCount: 0 }];
  }
  return paragraphs;
}

function formatTimestamp(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

function projectTitle(project) {
  return project?.title?.trim() || "Transcript";
}

const THAI_RE = /\p{Script=Thai}/u;
const THAI_FONT = fileURLToPath(new URL("../assets/Sarabun-Regular.ttf", import.meta.url));
const thaiWords = new Intl.Segmenter("th", { granularity: "word" });

/**
 * The standard PDF fonts have no Thai letters, so Thai gets its own font. The
 * PDF writer breaks lines at spaces only, so Thai also gets its lines here;
 * `indent` is what already stands on the first one.
 */
function write(doc, text, { paragraphGap = 0, indent = 0, ...options } = {}) {
  if (!THAI_RE.test(text)) return doc.font("Helvetica").text(pdfSafe(text), { paragraphGap, ...options });
  doc.font(THAI_FONT);
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right - 14; // never so full that it wraps again
  const lines = [""];
  for (const { segment } of thaiWords.segment(text)) {
    const room = width - (lines.length === 1 ? indent : 0);
    const last = lines.length - 1;
    if (lines[last] && doc.widthOfString((lines[last] + segment).trimEnd()) > room) lines.push(segment.trimStart());
    else lines[last] += segment;
  }
  doc.text(lines.map((l) => l.trimEnd()).join("\n"), options);
  doc.y += paragraphGap;
  return doc;
}

/** Standard PDF fonts are WinAnsi — map curly punctuation, drop the rest. */
function pdfSafe(text) {
  return String(text)
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013]/g, "-")
    .replace(/[\u2014]/g, "—")
    .replace(/[\u2026]/g, "...")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2026]/g, "");
}

function metaLine(project) {
  const parts = [];
  if (project?.created_at) {
    parts.push(new Date(project.created_at).toLocaleDateString("en-US", {
      year: "numeric", month: "long", day: "numeric",
    }));
  }
  if (Number.isFinite(Number(project?.duration_seconds)) && Number(project.duration_seconds) > 0) {
    const s = Math.round(Number(project.duration_seconds));
    parts.push(`${Math.floor(s / 60)} min`);
  }
  return parts.join(" · ");
}

export function transcriptFilename(project, ext) {
  const slug =
    String(project?.title ?? "transcript")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "transcript";
  const date = new Date().toISOString().slice(0, 10);
  return `${slug}-${date}.${ext}`;
}

export function buildMarkdown(project) {
  const lines = [
    `# ${projectTitle(project)}`,
    "",
  ];
  const meta = metaLine(project);
  if (meta) lines.push(`_${meta}_`, "");
  for (const p of groupParagraphs(project?.transcript_json)) {
    lines.push(`**[${formatTimestamp(p.start)}]** ${p.text}`, "");
  }
  return lines.join("\n");
}

export async function buildPdf(project) {
  const doc = new PDFDocument({ margin: 72, size: "A4", info: { Title: projectTitle(project) } });
  const chunks = [];
  const done = new Promise((resolve) => doc.on("end", resolve));
  doc.on("data", (chunk) => chunks.push(chunk));

  write(doc.fontSize(20), projectTitle(project), { paragraphGap: 6 });
  const meta = metaLine(project);
  if (meta) {
    write(doc.fontSize(10).fillColor("#666666"), meta);
    doc.fillColor("#000000");
  }
  doc.moveDown(1);

  for (const p of groupParagraphs(project?.transcript_json)) {
    const stamp = `[${formatTimestamp(p.start)}] `;
    write(doc.fontSize(11).fillColor("#FF5D1C"), stamp, { continued: true, lineGap: 3 });
    write(doc.fillColor("#000000"), p.text, { paragraphGap: 10, lineGap: 3, indent: doc.widthOfString(stamp) });
  }
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

export async function buildDocx(project) {
  const children = [
    new Paragraph({ text: projectTitle(project), heading: HeadingLevel.HEADING_1 }),
  ];
  const meta = metaLine(project);
  if (meta) {
    children.push(new Paragraph({ children: [new TextRun({ text: meta, italics: true, color: "666666" })] }));
  }
  for (const p of groupParagraphs(project?.transcript_json)) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: `[${formatTimestamp(p.start)}] `, bold: true, color: "FF5D1C" }),
          new TextRun({ text: p.text }),
        ],
        spacing: { after: 200 },
      })
    );
  }

  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}
