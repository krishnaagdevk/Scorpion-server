export async function getSettings(env) {
  const row = await env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'free_mode'",
  ).first();
  return { freeMode: row?.value === "1" };
}

export async function saveSettings(env, { freeMode }) {
  await env.DB.prepare(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('free_mode', ?)",
  )
    .bind(freeMode ? "1" : "0")
    .run();
}

// Where each website download button points. Edited in /admin; empty means "coming soon".
export const DOWNLOADS = [
  ["win-installer", "Windows installer (.exe)"],
  ["win-portable", "Windows portable (.exe)"],
  ["mac-arm64", "Mac, Apple Silicon (.dmg)"],
  ["mac-x64", "Mac, Intel (.dmg)"],
  ["linux-appimage", "Linux (.AppImage)"],
];

export async function getDownloads(env) {
  const row = await env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'downloads'",
  ).first();
  return row ? JSON.parse(row.value) : {};
}

export async function saveDownloads(env, links) {
  await env.DB.prepare(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('downloads', ?)",
  )
    .bind(JSON.stringify(links))
    .run();
}
