export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });

export const redirect = (location) =>
  new Response(null, { status: 303, headers: { location } });

export const text = (body, status = 200, headers = {}) =>
  new Response(body, { status, headers });

// Body of a JSON request, or null when it is missing or malformed.
export async function readJson(req) {
  try {
    return await req.json();
  } catch (_) {
    return null;
  }
}
