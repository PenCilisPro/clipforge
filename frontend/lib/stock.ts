/**
 * Stock stills used on the landing page. All are from Unsplash under the
 * Unsplash License (free for commercial use, no attribution required).
 * Served from Unsplash's image CDN, which crops and resizes on the fly.
 *
 * Keys map to Unsplash photo ids (images.unsplash.com/photo-<id>).
 */
export const STOCK = {
  studioWide: "1576250671051-8937769d186c",
  studioGuest: "1576250671305-e8596e48d76c",
  headphones: "1694881227503-ddc502d4b4cc",
  duo: "1559523161-0fc0d8b38a7a",
  standing: "1638389746457-ac5ff8228bec",
  laugh: "1593697909683-bccb1b9e68a4",
  streamer: "1542751371-adc38448a05e",
  educator: "1713946598377-891884fa90de",
  editing: "1614963326505-843868e1d83a",
} as const;

export type StockKey = keyof typeof STOCK;

/** Cropped, resized Unsplash URL. Vertical crops center on faces. */
export function stock(key: StockKey, w: number, h: number, extra = "") {
  const crop = extra ? extra : "crop=faces,center";
  return `https://images.unsplash.com/photo-${STOCK[key]}?w=${w}&h=${h}&fit=crop&${crop}&q=75&auto=format`;
}
