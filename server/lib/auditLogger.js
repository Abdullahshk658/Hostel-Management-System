const supabase = require("./supabaseClient");

function safeJson(v) {
  try {
    return v === undefined ? {} : v;
  } catch {
    return {};
  }
}

/**
 * Minimal audit logging helper.
 * If Supabase isn't configured, this becomes a no-op (keeps app working in demo mode).
 */
async function logAudit({
  action,
  entityType,
  entityId,
  actorUserId = null,
  ip = null,
  metadata = {},
} = {}) {
  try {
    if (!supabase) {
      // Demo/dev mode: just log to server console.
      console.log("[Audit] (demo)", {
        action,
        entityType,
        entityId,
        actorUserId,
        ip,
        metadata: safeJson(metadata),
      });
      return { ok: false, source: "demo" };
    }

    await supabase.from("audit_logs").insert({
      action: action || null,
      entity_type: entityType || null,
      entity_id: entityId || null,
      actor_user_id: actorUserId,
      ip_address: ip || null,
      metadata: safeJson(metadata),
    });

    return { ok: true, source: "db" };
  } catch (err) {
    // Never break the main request flow due to audit logging issues.
    console.error("[Audit] Failed:", err?.message || err);
    return { ok: false, source: "error" };
  }
}

module.exports = { logAudit };
