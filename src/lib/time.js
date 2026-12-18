import { DAY_MS } from "./config.js";

export function tzOffsetMs(env) {
  const minutes = Number.parseInt(env.TZ_OFFSET_MINUTES ?? "330", 10);
  return (Number.isFinite(minutes) ? minutes : 330) * 60000;
}

// Epoch ms of the next local midnight.
export function nextMidnight(now, env) {
  const off = tzOffsetMs(env);
  return Math.floor((now + off) / DAY_MS) * DAY_MS + DAY_MS - off;
}

export const startOfToday = (now, env) => nextMidnight(now, env) - DAY_MS;

// "2026-01-10 18:30" in the configured local time.
export const formatLocal = (ms, env) =>
  new Date(ms + tzOffsetMs(env)).toISOString().replace("T", " ").slice(0, 16);
