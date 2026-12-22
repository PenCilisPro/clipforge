const dev = process.env.NODE_ENV !== "production";

const origin = (url, fallback = "") => {
  try {
    return new URL(url).origin;
  } catch {
    return fallback;
  }
};
const api = origin(process.env.NEXT_PUBLIC_API_URL, "http://localhost:4000");
const authDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
  ? `https://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN}`
  : "https://*.firebaseapp.com";

/**
 * What a page may load and where it may send data. If something new is blocked,
 * the browser console names the address: add it to the matching line.
 *
 * Scripts keep 'unsafe-inline' because Next.js puts its page data in inline
 * scripts; dropping it means rendering every page on request with a nonce.
 */
const csp = {
  "default-src": ["'self'"],
  "script-src": [
    "'self'",
    "'unsafe-inline'",
    ...(dev ? ["'unsafe-eval'"] : []),
    // Google sign-in, and the reCAPTCHA check Firebase can switch on for it.
    "https://apis.google.com",
    "https://www.google.com/recaptcha/",
    "https://www.gstatic.com/recaptcha/",
  ],
  "style-src": ["'self'", "'unsafe-inline'"],
  "font-src": ["'self'", "data:"],
  // Avatars, stock footage and video thumbnails come from many hosts.
  "img-src": ["'self'", "https:", "data:", "blob:"],
  "media-src": ["'self'", "https:", "data:", "blob:"],
  "connect-src": [
    "'self'",
    api,
    // Sign-in, token refresh and Firestore.
    "https://*.googleapis.com",
    "https://www.google.com/recaptcha/",
    // Direct uploads to storage.
    "https://*.r2.cloudflarestorage.com",
    "https://*.supabase.co",
    "wss://*.supabase.co",
    ...(dev ? ["ws:"] : []),
  ],
  "frame-src": [authDomain, "https://www.google.com/recaptcha/"],
  "worker-src": ["'self'", "blob:"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
};

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: Object.entries(csp)
      .map(([name, sources]) => `${name} ${sources.join(" ")}`)
      .join("; "),
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Not plain "same-origin": the Google sign-in window has to report back.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The site draws its own <img> tags, so the image resizer is only an open door.
  images: { unoptimized: true },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default nextConfig;
