export async function listPlans(env, { enabledOnly = false } = {}) {
  const where = enabledOnly ? " WHERE enabled = 1" : "";
  return (
    await env.DB.prepare(
      `SELECT id, name, price, days, enabled FROM plans${where} ORDER BY days, id`,
    ).all()
  ).results;
}

export const getPlan = (env, id) =>
  env.DB.prepare(
    "SELECT id, name, price, days FROM plans WHERE id = ? AND enabled = 1",
  )
    .bind(id)
    .first();

// Only the price is editable: the two plans (1 day, 1 week) are fixed in schema.sql.
export const setPlanPrice = (env, id, price) =>
  env.DB.prepare("UPDATE plans SET price = ? WHERE id = ?").bind(price, id).run();
