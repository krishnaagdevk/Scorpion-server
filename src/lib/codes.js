// Pass codes: 12 characters, no look-alikes (0/O, 1/I), shown as XXXX-XXXX-XXXX.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 characters, so byte % 32 is unbiased

const group = (chars) => chars.match(/.{1,4}/g)?.join("-") ?? "";

export const newCode = () =>
  group(Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => ALPHABET[b % 32]).join(""));

// Accepts any case, spaces and missing dashes.
export const normalizeCode = (input) =>
  group(String(input ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16));
