export async function isBanned(env, device) {
  return Boolean(
    await env.DB.prepare("SELECT 1 AS x FROM bans WHERE device = ?")
      .bind(device)
      .first(),
  );
}

export async function ban(env, device, reason = "") {
  await env.DB.prepare(
    "INSERT OR REPLACE INTO bans (device, reason, created_at) VALUES (?, ?, ?)",
  )
    .bind(device, String(reason).slice(0, 200), Date.now())
    .run();
}

export async function unban(env, device) {
  await env.DB.prepare("DELETE FROM bans WHERE device = ?").bind(device).run();
}

export async function listBans(env, limit = 100) {
  return (
    (
      await env.DB.prepare(
        "SELECT device, reason FROM bans ORDER BY created_at DESC LIMIT ?",
      )
        .bind(limit)
        .all()
    ).results || []
  );
}
