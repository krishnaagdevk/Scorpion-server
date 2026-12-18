// Per-IP limit through Cloudflare's rate limiting binding (see wrangler.toml).
// Without the binding (tests, local dev) nothing is limited.
export async function overLimit(env, binding, req) {
  if (!env[binding]) return false;
  const key = req.headers.get("cf-connecting-ip") || "unknown";
  return !(await env[binding].limit({ key })).success;
}
