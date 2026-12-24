/**
 * The "connect this account?" page shown when YouTube, TikTok or Meta sends
 * someone back after they said yes.
 *
 * The return address only proves which ClipForge account started the
 * connection, not that the person who approved it is that user. Without this
 * page, someone could start a connection, send the link to a creator, and end
 * up able to post to the creator's channel. So the page names the ClipForge
 * account the channel would be added to, and nothing is saved until they agree.
 * It works for the website and the phone app alike, because both open it in a
 * browser.
 */
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** "pencil@gmail.com" → "pe•••@gmail.com": enough to recognise your own. */
export function maskEmail(email) {
  const [name, domain] = String(email ?? "").split("@");
  if (!name || !domain) return "a ClipForge account with no confirmed email";
  return `${name.slice(0, 2)}•••@${domain}`;
}

const NAMES = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook" };

/** Origins the form may end up on: Chrome checks form-action on redirects too. */
export function connectPageCsp(frontendUrl) {
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `form-action 'self' ${new URL(frontendUrl).origin} clipforge:`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join("; ");
}

export function connectPageHtml({ platform, channel, account, ticket }) {
  const name = NAMES[platform] ?? platform;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Connect ${esc(name)} to ClipForge</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText}
main{max-width:22rem;padding:1.5rem}
h1{font-size:1.375rem;line-height:1.25;margin:0 0 .75rem}
p{margin:0 0 1rem}
button{width:100%;min-height:44px;border-radius:999px;font:inherit;font-weight:600;cursor:pointer;margin-top:.5rem}
.yes{border:0;background:CanvasText;color:Canvas}
.no{border:1px solid GrayText;background:transparent;color:inherit}
</style></head><body><main>
<h1>Connect ${esc(name)} to ClipForge?</h1>
<p>${channel ? `<strong>${esc(channel)}</strong>` : `This ${esc(name)} account`} will be added to the ClipForge account <strong>${esc(account)}</strong>, which will be able to post to it.</p>
<p>If that isn't your ClipForge account, choose Cancel.</p>
<form method="post" action="/api/social/${esc(platform)}/confirm">
<input type="hidden" name="ticket" value="${esc(ticket)}">
<button class="yes" name="choice" value="connect">Connect</button>
<button class="no" name="choice" value="cancel">Cancel</button>
</form></main></body></html>`;
}
