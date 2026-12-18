export const DAY_MS = 86400000;
export const TRIAL_MS = 20 * 60 * 1000;
export const DEVICE_RE = /^[A-Za-z0-9-]{16,64}$/;
// Only a hashed machine id gets a trial; the app's random fallback id does not.
export const MACHINE_RE = /^[a-f0-9]{64}$/;
