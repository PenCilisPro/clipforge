/**
 * Works out where to cut a long recording. Whisper is sent about two minutes
 * at a time, and a cut in the middle of a word loses that word, so each cut
 * moves back to the quietest moment near the target length.
 */

export const BYTES_PER_SECOND = 16000 * 2; // 16 kHz, 16-bit, mono
export const SLICE_SECONDS = 120;
const SEARCH_SECONDS = 20;
/** A tail shorter than this joins the slice before it. */
const MIN_TAIL_SECONDS = 10;
export const MAX_SLICE_SECONDS = SLICE_SECONDS + MIN_TAIL_SECONDS;

/** Below this a whole slice is silence, and not worth spending allowance on. */
export const SILENCE_DB = -60;

/** RMS loudness of bytes [from, to) of 16-bit PCM, in dBFS (floor -90). */
export function loudnessDb(buffer, from = 0, to = buffer.length) {
  let sum = 0;
  let n = 0;
  for (let i = from; i + 1 < to; i += 2) {
    const v = buffer.readInt16LE(i) / 32768;
    sum += v * v;
    n++;
  }
  const rms = n ? Math.sqrt(sum / n) : 0;
  return rms > 0 ? Math.max(-90, 20 * Math.log10(rms)) : -90;
}

/** Offset (bytes) of the middle of the quietest 300 ms in the buffer. */
export function quietestOffset(buffer) {
  const frame = BYTES_PER_SECOND / 10;
  const levels = [];
  for (let off = 0; off + frame <= buffer.length; off += frame) {
    levels.push(10 ** (loudnessDb(buffer, off, off + frame) / 10));
  }
  if (levels.length < 3) return buffer.length & ~1;
  let best = levels.length - 2;
  let bestLevel = Infinity;
  for (let i = 1; i < levels.length - 1; i++) {
    const level = levels[i - 1] + levels[i] + levels[i + 1];
    // <= : of equally quiet spots, take the latest (longer slices, fewer calls)
    if (level <= bestLevel) {
      bestLevel = level;
      best = i;
    }
  }
  return best * frame + frame / 2;
}

/**
 * @param read async (offset, length) => Buffer
 * @returns [{ from, to }] byte ranges covering the whole file
 */
export async function planSlices(read, totalBytes) {
  const target = SLICE_SECONDS * BYTES_PER_SECOND;
  const search = SEARCH_SECONDS * BYTES_PER_SECOND;
  const slices = [];
  let from = 0;
  while (totalBytes - from > target + MIN_TAIL_SECONDS * BYTES_PER_SECOND) {
    const windowStart = from + target - search;
    const to = windowStart + quietestOffset(await read(windowStart, search));
    slices.push({ from, to });
    from = to;
  }
  if (totalBytes > from) slices.push({ from, to: totalBytes });
  return slices;
}
