/**
 * server/routes/rooms.js
 *
 * Express router handling all /api/rooms/* endpoints.
 *
 * Endpoints:
 *   GET  /api/rooms?search=&block=&limit=&offset=  (returns rooms + computed occupancy count)
 *   POST /api/rooms                                (create room)
 *   PATCH /api/rooms/:id                           (update room)
 *
 * Occupancy indicator:
 *   Computed live from attendance_logs latest status per user,
 *   grouped by users.room_id.
 */

const express = require("express");
const router = express.Router();
const supabase = require("../lib/supabaseClient");

const { logAudit } = require("../lib/auditLogger");
const { notifyAction } = require("../lib/notifications");

function asInt(v, fallback) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function jsonError(res, statusCode, message) {
  return res.status(statusCode).json({ error: message });
}

router.get("/", async (req, res) => {
  try {
    const {
      search,
      block,
      // we keep is_occupied filter optional but occupancy is computed read-only for Phase C
      limit: limitRaw,
      offset: offsetRaw,
    } = req.query;

    const limit = Math.min(asInt(limitRaw, 50), 500);
    const offset = Math.max(asInt(offsetRaw, 0), 0);

    // Demo fallback not implemented for Phase C rooms/users CRUD yet
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");

    let query = supabase
      .from("rooms")
      .select("id, room_number, capacity, floor_number, block, is_occupied, created_at, updated_at", {
        count: "exact",
      });

    if (search && typeof search === "string" && search.trim()) {
      const s = search.trim();
      query = query.or(`room_number.ilike.%${s}%,block.ilike.%${s}%`);
    }

    if (block && typeof block === "string" && block.trim()) {
      query = query.eq("block", block.trim());
    }

    query = query.order("room_number", { ascending: true }).range(offset, offset + limit - 1);

    const { data: rooms, error, count } = await query;
    if (error) {
      console.error("[Rooms GET] Query error:", error);
      return res.status(500).json({ error: "Failed to fetch rooms" });
    }

    const roomIds = (rooms ?? []).map((r) => r.id);
    if (!roomIds.length) {
      return res.status(200).json({
        success: true,
        total: count ?? 0,
        limit,
        offset,
        rooms: (rooms ?? []).map((r) => ({ ...r, insideCount: 0, occupiedCount: 0 })),
      });
    }

    // Step 1: get users in these rooms
    // Occupancy indicator is computed read-only from the latest attendance_logs per user.

    // Step A: get active users in these rooms
    const { data: usersInRooms, error: usersErr } = await supabase
      .from("users")
      .select("id, room_id")
      .in("room_id", roomIds);

    if (usersErr) {
      console.error("[Rooms GET] users query error:", usersErr);
      return res.status(500).json({ error: "Failed to compute occupancy" });
    }

    const userIds = (usersInRooms ?? []).map((u) => u.id);
    if (!userIds.length) {
      return res.status(200).json({
        success: true,
        total: count ?? 0,
        limit,
        offset,
        rooms: (rooms ?? []).map((r) => ({ ...r, insideCount: 0, occupiedCount: 0 })),
      });
    }

    // Step B: fetch latest attendance log per user
    // Using distinct on requires raw SQL; Supabase JS supports rpc for that.
    // We'll approximate by fetching latest few logs and selecting max per user in JS.
    const { data: latestCandidates, error: candErr } = await supabase
      .from("attendance_logs")
      .select("user_id,status,timestamp")
      .in("user_id", userIds)
      .order("timestamp", { ascending: false })
      .limit(5000);

    if (candErr) {
      console.error("[Rooms GET] latest candidates error:", candErr);
      return res.status(500).json({ error: "Failed to compute occupancy" });
    }

    const latestByUser = new Map();
    for (const row of latestCandidates ?? []) {
      if (!latestByUser.has(row.user_id)) latestByUser.set(row.user_id, row);
    }

    const insideByRoom = new Map();
    for (const [userId, log] of latestByUser.entries()) {
      const u = usersInRooms.find((x) => x.id === userId);
      if (!u?.room_id) continue;
      if (log?.status === "Inside") {
        insideByRoom.set(u.room_id, (insideByRoom.get(u.room_id) ?? 0) + 1);
      }
    }

    const roomsWithOcc = (rooms ?? []).map((r) => {
      const insideCount = insideByRoom.get(r.id) ?? 0;
      return {
        ...r,
        insideCount,
        occupiedCount: insideCount, // semantic: inside residents
      };
    });

    return res.status(200).json({
      success: true,
      source: "live",
      total: count ?? roomsWithOcc.length,
      limit,
      offset,
      rooms: roomsWithOcc,
    });
  } catch (err) {
    console.error("[Rooms GET] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/", async (req, res) => {
  try {
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");

    const { room_number, capacity, floor_number, block } = req.body ?? {};

    if (!room_number || typeof room_number !== "string") {
      return jsonError(res, 400, "room_number is required (string).");
    }

    const cap = capacity === undefined ? 2 : Number(capacity);
    if (!Number.isFinite(cap) || cap <= 0) {
      return jsonError(res, 400, "capacity must be a positive number.");
    }

    const payload = {
      room_number: room_number.trim(),
      capacity: Math.trunc(cap),
      floor_number: floor_number === undefined || floor_number === null ? null : Number(floor_number),
      block: block === undefined || block === null ? null : String(block).trim(),
      is_occupied: false,
    };

    const { data, error } = await supabase.from("rooms").insert(payload).select().single();

    if (error) {
      console.error("[Rooms POST] error:", error);
      // handle unique conflict best-effort
      return jsonError(res, 409, error.message || "Failed to create room");
    }

    await logAudit({
      action: "room_create",
      entityType: "rooms",
      entityId: data?.id,
      actorUserId: null,
      ip: null,
      metadata: { room_number: data?.room_number, capacity: data?.capacity, block: data?.block, floor_number: data?.floor_number },
    });

    await notifyAction({
      type: "room_create",
      actorUserId: null,
      entityType: "rooms",
      entityId: data?.id,
      ip: null,
      metadata: { room_number: data?.room_number, capacity: data?.capacity, block: data?.block, floor_number: data?.floor_number },
    });

    return res.status(201).json({ success: true, room: data });
  } catch (err) {
    console.error("[Rooms POST] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");

    const { id } = req.params;
    const { room_number, capacity, floor_number, block } = req.body ?? {};

    const payload = {};
    if (room_number !== undefined) payload.room_number = String(room_number).trim();
    if (capacity !== undefined) payload.capacity = Math.trunc(Number(capacity));
    if (floor_number !== undefined) payload.floor_number = floor_number === null ? null : Number(floor_number);
    if (block !== undefined) payload.block = block === null ? null : String(block).trim();

    if (!Object.keys(payload).length) {
      return jsonError(res, 400, "No fields provided for update.");
    }

    const { data, error } = await supabase
      .from("rooms")
      .update(payload)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("[Rooms PATCH] error:", error);
      return jsonError(res, 500, "Failed to update room");
    }

    await logAudit({
      action: "room_update",
      entityType: "rooms",
      entityId: data?.id,
      actorUserId: null,
      ip: null,
      metadata: { room_number: data?.room_number, capacity: data?.capacity, block: data?.block, floor_number: data?.floor_number },
    });

    await notifyAction({
      type: "room_update",
      actorUserId: null,
      entityType: "rooms",
      entityId: data?.id,
      ip: null,
      metadata: { room_number: data?.room_number, capacity: data?.capacity, block: data?.block, floor_number: data?.floor_number },
    });

    return res.status(200).json({ success: true, room: data });
  } catch (err) {
    console.error("[Rooms PATCH] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
