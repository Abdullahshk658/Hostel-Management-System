"use strict";
/**
 * routes/rooms.js
 * ──────────────────────────────────────────────────────────────────────────────
 * FIXES applied:
 *  1. PATCH /api/rooms/:id now validates `capacity` (must be 1-20) before
 *     touching the database.  Without this, any integer (or NaN) was accepted.
 *  2. POST /api/rooms/:id has the same validation for consistency.
 *  3. Demo fallback added for all GET / POST / PATCH / DELETE operations.
 * ──────────────────────────────────────────────────────────────────────────────
 */

const express = require("express");
const router  = express.Router();
const demo    = require("../demoStore");

const IS_DEMO =
  process.env.DEMO_MODE === "true" || !process.env.SUPABASE_URL;

let _supabase;
function getDb() {
  if (!_supabase) {
    const { createClient } = require("@supabase/supabase-js");
    _supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_KEY
    );
  }
  return _supabase;
}

/**
 * FIX #1/#2 – Validate capacity.
 * Returns an error string if invalid, null if valid.
 */
function validateCapacity(raw) {
  if (raw === undefined || raw === null) return null; // field not provided — fine
  const cap = parseInt(raw, 10);
  if (isNaN(cap) || cap < 1 || cap > 20) {
    return "capacity must be an integer between 1 and 20";
  }
  return null;
}

// ── GET /api/rooms ─────────────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const {
      search,
      block,
      is_occupied,
      page:  pageRaw  = "1",
      limit: limitRaw = "20",
    } = req.query;

    const page  = Math.max(1, parseInt(pageRaw,  10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(limitRaw, 10) || 20));

    if (IS_DEMO) {
      const isOcc =
        is_occupied !== undefined
          ? is_occupied === "true"
          : undefined;
      const result = demo.getRooms({
        search,
        block,
        is_occupied: isOcc,
        page,
        limit,
      });
      return res.json(result);
    }

    const db = getDb();
    let query = db.from("rooms").select("*", { count: "exact" });

    if (search)      query = query.ilike("room_number", `%${search}%`);
    if (block)       query = query.eq("block", block);
    if (is_occupied !== undefined)
      query = query.eq("is_occupied", is_occupied === "true");

    const offset = (page - 1) * limit;
    query = query.range(offset, offset + limit - 1).order("room_number");

    const { data, count, error } = await query;
    if (error) throw error;

    return res.json({ data, total: count });
  } catch (err) {
    console.error("[GET /rooms]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /api/rooms/:id ─────────────────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (IS_DEMO) {
      const room = demo.getRoomById(id);
      if (!room) return res.status(404).json({ error: "Room not found" });
      return res.json(room);
    }

    const { data, error } = await getDb()
      .from("rooms")
      .select("*")
      .eq("id", id)
      .single();

    if (error) return res.status(404).json({ error: "Room not found" });
    return res.json(data);
  } catch (err) {
    console.error("[GET /rooms/:id]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /api/rooms ────────────────────────────────────────────────────────────
router.post("/", async (req, res) => {
  try {
    const { room_number, capacity, floor_number, block } = req.body;

    if (!room_number) {
      return res.status(400).json({ error: "room_number is required" });
    }

    // FIX #2 – validate capacity on create too
    const capErr = validateCapacity(capacity);
    if (capErr) return res.status(400).json({ error: capErr });

    if (IS_DEMO) {
      const room = demo.createRoom({
        room_number,
        capacity:     capacity    ?? 2,
        floor_number: floor_number ?? 1,
        block:        block        ?? "A",
      });
      return res.status(201).json(room);
    }

    const { data, error } = await getDb()
      .from("rooms")
      .insert([
        {
          room_number,
          capacity:     Number(capacity)     || 2,
          floor_number: Number(floor_number) || 1,
          block:        block || "A",
        },
      ])
      .select()
      .single();

    if (error) throw error;
    return res.status(201).json(data);
  } catch (err) {
    console.error("[POST /rooms]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── PATCH /api/rooms/:id ────────────────────────────────────────────────────────
router.patch("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { capacity, room_number, floor_number, block, is_occupied } = req.body;

    // FIX #1 – validate capacity when supplied
    const capErr = validateCapacity(capacity);
    if (capErr) return res.status(400).json({ error: capErr });

    // Build update object from only the fields explicitly provided
    const fields = {};
    if (room_number  !== undefined) fields.room_number  = room_number;
    if (capacity     !== undefined) fields.capacity     = parseInt(capacity, 10);
    if (floor_number !== undefined) fields.floor_number = parseInt(floor_number, 10);
    if (block        !== undefined) fields.block        = block;
    if (is_occupied  !== undefined) fields.is_occupied  = is_occupied;

    if (Object.keys(fields).length === 0) {
      return res.status(400).json({ error: "No valid fields to update" });
    }

    if (IS_DEMO) {
      const room = demo.updateRoom(id, fields);
      if (!room) return res.status(404).json({ error: "Room not found" });
      return res.json(room);
    }

    const { data, error } = await getDb()
      .from("rooms")
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .single();

    if (error) return res.status(404).json({ error: "Room not found" });
    return res.json(data);
  } catch (err) {
    console.error("[PATCH /rooms/:id]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── DELETE /api/rooms/:id ────────────────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (IS_DEMO) {
      const ok = demo.deleteRoom(id);
      if (!ok) return res.status(404).json({ error: "Room not found" });
      return res.status(204).end();
    }

    const { error } = await getDb()
      .from("rooms")
      .delete()
      .eq("id", id);

    if (error) return res.status(404).json({ error: "Room not found" });
    return res.status(204).end();
  } catch (err) {
    console.error("[DELETE /rooms/:id]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
