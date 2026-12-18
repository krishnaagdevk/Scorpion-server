import { b64u, encode, fromB64 } from "./encoding.js";

let cache = { raw: null, key: null };

async function signingKey(env) {
  if (!env.SIGNING_KEY) throw new Error("SIGNING_KEY not configured");
  if (cache.raw !== env.SIGNING_KEY) {
    cache = {
      raw: env.SIGNING_KEY,
      key: await crypto.subtle.importKey(
        "pkcs8",
        fromB64(env.SIGNING_KEY),
        { name: "Ed25519" },
        false,
        ["sign"],
      ),
    };
  }
  return cache.key;
}

// Token = base64url(payload) "." base64url(Ed25519 signature of that payload text).
// Ed25519 is deterministic: the same arguments always give the same code.
export async function signToken(env, { device, iat, exp, kind }) {
  const payload = b64u(
    encode(JSON.stringify({ v: 1, d: device, iat, exp, kind })),
  );
  const sig = await crypto.subtle.sign(
    { name: "Ed25519" },
    await signingKey(env),
    encode(payload),
  );
  return `${payload}.${b64u(sig)}`;
}
