// Plain x.y.z versions only (no pre-release tags).
export const VERSION_RE = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

// Negative when a < b, 0 when equal, positive when a > b.
export function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
