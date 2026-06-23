const supabase = require("./supabaseClient");

function safeJson(v) {
  try {
    return v === undefined ? {} : v;
  } catch {
    return {};
  }
}

/**
 * Notification stubs.
 * Minimal first pass: writes to console; optionally stores in notifications table if present.
 */
async function notifyAction({ type, actorUserId = null, entityType = null, entityId = null, ip = null, metadata = {} } = {}) {
  const payload = {
    type: type || null,
    actor_user_id: actorUserId,
    entity_type: entityType,
    entity_id: entityId,
    ip_address: ip,
    metadata: safeJson(metadata),
    created_at: new Date().toISOString(),
  };

  // Always log
  console.log("[Notification stub]", payload);

  try {
    if (!supabase) return { ok: false, source: "demo" };

    // Only attempt DB insert if table exists; if not, ignore failures.
    const { error } = await supabase.from("notifications").insert({
      type: payload.type,
      actor_user_id: payload.actor_user_id,
      entity_type: payload.entity_type,
      entity_id: payload.entity_id,
      ip_address: payload.ip_address,
      metadata: payload.metadata,
    });

    // Supabase returns error instead of throwing for many cases; ignore "undefined table" errors.
    if (error) {
      // Do not break request flow
      console.warn("[Notification stub] DB insert skipped:", error.message || error);
      return { ok: false, source: "error", error: error.message || String(error) };
    }

    return { ok: true, source: "db" };
  } catch (err) {
    console.warn("[Notification stub] DB insert skipped:", err?.message || err);
    return { ok: false, source: "error" };
  }
}

module.exports = { notifyAction };
