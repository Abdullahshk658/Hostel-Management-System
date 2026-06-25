"use strict";
/**
 * routes/attendance.js
 * ──────────────────────────────────────────────────────────────────────────────
 * FIXES applied:
 *  1. PostgREST search injection: escape %, _, \ in `search` param before
 *     embedding in ILIKE query (same pattern as students.js).
 *  2. Demo fallback for GET list, POST upsert, and CSV export.
 *  3. CSV export is now inline (streams response) instead of a redirect.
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
 * FIX #1 – Sanitise a raw string before embedding in a PostgREST ILIKE filter.
 */
function sanitiseSearch(raw) {
  return String(raw)
    .replace(/[%_\\]/g, "\\$&")
    .slice(0, 200);
}

// ── GET /api/attendance ───────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const {
      date,
      student_id,
      status,
      search,
      page:  pageRaw  = "1",
      limit: limitRaw = "50",
    } = req.query;

    const page  = Math.max(1, parseInt(pageRaw,  10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(limitRaw, 10) || 50));

    if (IS_DEMO) {
      const result = demo.getAttendance({
        date,
        student_id,
        status,
        search,
        page,
        limit,
      });
      return res.json(result);
    }

    const db = getDb();
    let query = db.from("attendance").select("*", { count: "exact" });

    if (date)       query = query.eq("date",       date);
    if (student_id) query = query.eq("student_id", student_id);
    if (status)     query = query.eq("status",     status);
    if (search) {
      // FIX #1 – sanitise before PostgREST ILIKE
      const safe = sanitiseSearch(search);
      query = query.ilike("student_name", `%${safe}%`);
    }

    const offset = (page - 1) * limit;
    query = query
      .range(offset, offset + limit - 1)
      .order("created_at", { ascending: false });

    const { data, count, error } = await query;
    if (error) throw error;

    return res.json({ data, total: count });
  } catch (err) {
    console.error("[GET /attendance]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /api/attendance/export/csv ───────────────────────────────────────────
// Must come before /:id
router.get("/export/csv", async (req, res) => {
  try {
    const { date } = req.query;
    let records;

    if (IS_DEMO) {
      const result = demo.getAttendance({ date, limit: 10_000 });
      records = result.data;
    } else {
      let q = getDb()
        .from("attendance")
        .select("*")
        .order("date", { ascending: false })
        .order("student_name");
      if (date) q = q.eq("date", date);
      const { data, error } = await q;
      if (error) throw error;
      records = data;
    }

    // FIX: inline CSV response
    const header = "Date,Student Name,Status\r\n";
    const rows = records
      .map((r) =>
        [
          r.date || "",
          `"${(r.student_name || "").replace(/"/g, '""')}"`,
          r.status || "",
        ].join(",")
      )
      .join("\r\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="attendance-${date || "all"}.csv"`
    );
    return res.send(header + rows);
  } catch (err) {
    console.error("[GET /attendance/export/csv]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /api/attendance  (upsert a single record) ────────────────────────────
router.post("/", async (req, res) => {
  try {
    const { student_id, date, status } = req.body;

    if (!student_id || !date || !status) {
      return res
        .status(400)
        .json({ error: "student_id, date, and status are required" });
    }
    if (!["present", "absent", "leave"].includes(status)) {
      return res
        .status(400)
        .json({ error: "status must be one of: present, absent, leave" });
    }

    if (IS_DEMO) {
      const record = demo.upsertAttendance(student_id, date, status);
      return res.json(record);
    }

    const { data, error } = await getDb()
      .from("attendance")
      .upsert({ student_id, date, status }, { onConflict: "student_id,date" })
      .select()
      .single();

    if (error) throw error;
    return res.json(data);
  } catch (err) {
    console.error("[POST /attendance]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
