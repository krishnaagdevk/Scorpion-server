import { STYLES } from "./styles.js";
import { esc } from "../lib/encoding.js";

const SECURITY_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

// Shared page shell. `body` must already be escaped HTML.
export function page({
  title = "InterviewNote",
  body,
  status = 200,
  wide = false,
  tag = "",
  headers = {},
}) {
  const doc =
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${esc(title)}</title><link rel="icon" href="data:,"><style>${STYLES}</style></head>` +
    `<body><div class="wrap${wide ? " wide" : ""}">` +
    `<div class="brand">InterviewNote${tag ? `<span class="tag">${esc(tag)}</span>` : ""}</div>` +
    `${body}<div class="footer">InterviewNote pass service</div></div></body></html>`;
  return new Response(doc, {
    status,
    headers: { ...SECURITY_HEADERS, ...headers },
  });
}
