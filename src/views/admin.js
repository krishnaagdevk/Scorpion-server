import { esc } from "../lib/encoding.js";
import { formatLocal } from "../lib/time.js";
import { DOWNLOADS } from "../db/settings.js";
import { page } from "./layout.js";

const tile = (value, label) =>
  `<div class="tile"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;

// Ban button for a normal device, Banned pill + Unban button for one that is already banned.
const banForm = (device, banned = false) =>
  banned
    ? `<span class="pill warn">Banned</span> <form class="inline" method="post" action="/admin/unban">` +
      `<input type="hidden" name="device" value="${esc(device)}"><button class="small">Unban</button></form>`
    : `<form class="inline" method="post" action="/admin/ban">` +
      `<input type="hidden" name="device" value="${esc(device)}"><button class="small danger">Ban</button></form>`;

const hidden = (name, value) =>
  `<input type="hidden" name="${name}" value="${esc(value)}">`;

const rupees = (paise) => `₹${paise / 100}`;

// One form per plan: name and length are fixed, only the price changes.
const planForm = (plan) =>
  `<form method="post" action="/admin/plans/save">${hidden("id", plan.id)}` +
  `<b style="display:inline-block;min-width:80px">${esc(plan.name)}</b> ` +
  `₹<input name="price" type="text" value="${plan.price}" aria-label="${esc(plan.name)} price in rupees" style="width:90px" required> ` +
  `<button class="small">Save</button></form>`;

const STATUS_LABELS = {
  active: "Active",
  soft_update: "Soft update (recommend upgrade)",
  blocked: "Blocked (kill switch)",
};

const releaseForm = (release) =>
  `<form method="post" action="/admin/releases/save">` +
  (release
    ? `${hidden("version", release.version)}<b style="display:inline-block;min-width:80px">v${esc(release.version)}</b> `
    : `<input name="version" type="text" placeholder="1.2.3" pattern="\\d+\\.\\d+\\.\\d+" size="10" aria-label="Version" required> `) +
  `<select name="status" aria-label="Status">` +
  Object.entries(STATUS_LABELS)
    .map(
      ([value, label]) =>
        `<option value="${value}"${release?.status === value ? " selected" : ""}>${label}</option>`,
    )
    .join("") +
  `</select> <button class="small${release ? "" : " primary"}">${release ? "Save" : "Add version"}</button></form>` +
  (release
    ? `<form class="inline" method="post" action="/admin/releases/delete">${hidden("version", release.version)}<button class="small">Remove</button></form>`
    : "");

export function adminPage({
  sales,
  usage,
  settings,
  downloads,
  plans,
  orders,
  bans,
  releases,
  releaseConfig,
  query,
  env,
}) {
  const bannedIds = new Set(bans.map((b) => b.device));
  const orderRows =
    orders
      .map(
        (o) =>
          `<tr><td>${esc(formatLocal(o.paid_at || o.created_at, env))}</td>` +
          `<td>${esc(o.plan_name)}<br>${rupees(o.amount)} ${o.paid_at ? '<span class="pill">Paid</span>' : '<span class="pill warn">Not paid</span>'}</td>` +
          `<td class="mono">${esc(o.payment_id || o.id)}<br><span class="muted">${esc(o.device || "code not used yet")}</span>` +
          `${o.code ? `<textarea readonly aria-label="Code" onclick="this.select()">${esc(o.code)}</textarea>` : ""}</td>` +
          `<td>${o.device ? banForm(o.device, bannedIds.has(o.device)) : ""}</td></tr>`,
      )
      .join("") ||
    `<tr><td class="muted">${query ? "Nothing matches" : "No paid orders yet"}</td></tr>`;

  const banRows =
    bans
      .map(
        (b) =>
          `<tr><td class="mono">${esc(b.device)}</td><td>${esc(b.reason)}</td><td>` +
          `<form class="inline" method="post" action="/admin/unban"><input type="hidden" name="device" value="${esc(b.device)}">` +
          `<button class="small">Unban</button></form></td></tr>`,
      )
      .join("") || '<tr><td class="muted">No banned devices</td></tr>';

  return page({
    title: "InterviewNote admin",
    wide: true,
    tag: "Admin",
    body:
      `<div class="tiles">${tile(rupees(sales.today), "Revenue today")}${tile(rupees(sales.month), "Last 30 days")}` +
      `${tile(rupees(sales.total), "All time")}${tile(sales.orders, "Paid orders")}` +
      `${tile(sales.dayPasses, "1 day passes sold")}${tile(sales.weekPasses, "1 week passes sold")}` +
      `${tile(sales.active, "Computers with a pass now")}${tile(sales.unused, "Paid codes not used yet")}` +
      `${tile(usage.trials, "Computers that tried it")}${tile(usage.trials ? `${Math.round((usage.buyers / usage.trials) * 100)}%` : "0%", "Tried, then bought")}` +
      `${tile(usage.day, "Computers active, 24 hours")}${tile(usage.week, "Computers active, 7 days")}</div>` +
      `<div class="card"><h3>Plans</h3>${plans.map(planForm).join("")}` +
      `<p class="small muted">Price changes affect new orders only. A pass lasts 24 hours (1 day) or 7 days (1 week) from payment.</p></div>` +
      `<div class="card"><h3>App versions</h3>${releases.map(releaseForm).join("")}` +
      `<h3 style="margin-top:18px">Add or change a version</h3>${releaseForm(null)}` +
      `<h3 style="margin-top:18px">Update message</h3><form method="post" action="/admin/releases/config">` +
      `<label>Latest version <input name="latest_version" type="text" value="${esc(releaseConfig.latest_version)}" placeholder="1.2.0" size="10"></label>` +
      `<label>Download link<br><input name="download_url" type="text" inputmode="url" value="${esc(releaseConfig.download_url)}" placeholder="https://... (empty = use the website link for the user's system)" style="width:100%"></label>` +
      `<label>Message<br><textarea name="message" rows="2" style="width:100%" placeholder="Version {version} is no longer supported. Please install version {latest}.">${esc(releaseConfig.message)}</textarea></label>` +
      `<button class="primary">Save</button><p class="small muted">Versions not listed are active, or get a soft update if older than the latest version. Blocked versions cannot run the app (public builds only).</p></form></div>` +
      `<div class="card"><h3>Website download links</h3><form method="post" action="/admin/downloads">` +
      DOWNLOADS.map(
        ([key, label]) =>
          `<label>${esc(label)}<br><input name="${key}" type="text" inputmode="url" value="${esc(downloads[key])}" placeholder="https://..." style="width:100%"></label>`,
      ).join("") +
      `<button class="primary">Save links</button><p class="small muted">Leave a box empty to show "coming soon".</p></form></div>` +
      `<div class="card"><h3>${query ? "Search results" : "Recent paid orders"}</h3>` +
      `<form method="get" action="/admin"><input name="q" type="search" value="${esc(query)}" size="40" ` +
      `placeholder="code, payment id, order id or device id" aria-label="Find an order"> <button class="small">Find code</button></form>` +
      `<table>${orderRows}</table></div>` +
      `<div class="cols"><div class="card"><h3>Settings</h3><form method="post" action="/admin/settings">` +
      `<label><input name="free_mode" type="checkbox"${settings.freeMode ? " checked" : ""}> Free mode: everyone unlocked without paying</label>` +
      `<label>Free trial (minutes) <input name="trial_minutes" type="number" min="1" max="1440" value="${settings.trialMinutes}" size="6"></label>` +
      `<label>Remote timeout (ms) <input name="remote_timeout_ms" type="number" min="2000" max="60000" step="500" value="${settings.remoteTimeoutMs}" size="8"></label>` +
      `<button class="primary">Save settings</button></form></div>` +
      `<div class="card"><h3>Ban a device</h3><form method="post" action="/admin/ban">` +
      `<label><input name="device" type="text" placeholder="device id" size="34" required></label>` +
      `<label><input name="reason" type="text" placeholder="reason (optional)" size="34"></label>` +
      `<button class="danger">Ban device</button></form>` +
      `<h3 style="margin-top:18px">Unban a device</h3><form method="post" action="/admin/unban">` +
      `<label><input name="device" type="text" placeholder="device id" size="34" required></label>` +
      `<button>Unban device</button></form></div></div>` +
      `<div class="card"><h3>Banned devices (${bans.length})</h3><table>${banRows}</table></div>`,
  });
}
