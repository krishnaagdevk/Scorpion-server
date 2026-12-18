export const STATUSES = ["active", "soft_update", "blocked"];

export const listReleases = async (env) =>
  (await env.DB.prepare("SELECT version, status FROM releases").all()).results;

export const getRelease = (env, version) =>
  env.DB.prepare("SELECT status FROM releases WHERE version = ?").bind(version).first();

export const saveRelease = (env, version, status) =>
  env.DB.prepare("INSERT OR REPLACE INTO releases (version, status) VALUES (?, ?)")
    .bind(version, status)
    .run();

export const deleteRelease = (env, version) =>
  env.DB.prepare("DELETE FROM releases WHERE version = ?").bind(version).run();

// latest_version, message and download_url shown to users; edited in /admin, no redeploy.
export async function getReleaseConfig(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'release_config'").first();
  return { latest_version: "", message: "", download_url: "", ...(row ? JSON.parse(row.value) : {}) };
}

export const saveReleaseConfig = (env, config) =>
  env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('release_config', ?)")
    .bind(JSON.stringify(config))
    .run();
