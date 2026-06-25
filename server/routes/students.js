"use strict";
/**
 * routes/students.js
 * ──────────────────────────────────────────────────────────────────────────────
 * FIXES applied:
 *  1. parseInt(limitRaw, 50) → parseInt(limitRaw, 10)  [line ~58 in original]
 *  2. PostgREST search injection: escape %, _, \ before embedding in ILIKE
 *  3. Demo fallback for all CRUD operations
 *  4. CSV export is now inline (streams response) instead of a redirect
 * ──────────────────────────────────────────────────────────────────────────────
 */

const express = require("express");
const router = express.Router();
const demo = require("../demoStore");

const IS_DEMO =
  process.env.DEMO_MODE === "true" || !process.env.SUPABASE_URL;

// Lazy-init supabase so demo mode never requires the env vars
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
 * FIX #2 – Sanitise a raw string before embedding it in a PostgREST ILIKE.
 * Without this, a user could send a search like "%_%" and scan the whole table,
 * or craft patterns that cause unexpected query behaviour.
 */
function sanitiseSearch(raw) {
  return String(raw)
    .replace(/[%_\\]/g, "\\$&") // escape ILIKE meta-characters
    .slice(0, 200);              // hard cap prevents absurdly long patterns
}

// ── GET /api/students ─────────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const {
      search,
      status,
      room_id,
      page: pageRaw = "1",
      limit: limitRaw = "20",
    } = req.query;

    // FIX #1: radix was 50 – must be 10
    const page  = Math.max(1, parseInt(pageRaw,  10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(limitRaw, 10) || 20));

    if (IS_DEMO) {
      const result = demo.getStudents({ search, status, room_id, page, limit });
      return res.json(result);
    }

    const db = getDb();
    let query = db.from("students").select("*", { count: "exact" });

    if (search) {
      // FIX #2: sanitise before embedding in PostgREST filter
      const safe = sanitiseSearch(search);
      query = query.or(`name.ilike.%${safe}%,roll_number.ilike.%${safe}%`);
    }
    if (status)  query = query.eq("status",  status);
    if (room_id) query = query.eq("room_id", room_id);

    const offset = (page - 1) * limit;
    query = query.range(offset, offset + limit - 1).order("name");

    const { data, count, error } = await query;
    if (error) throw error;

    return res.json({ data, total: count });
  } catch (err) {
    console.error("[GET /students]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /api/students/export/csv ──────────────────────────────────────────────
// NOTE: this route MUST come before /:id so Express matches it first
router.get("/export/csv", async (req, res) => {
  try {
    let students;

    if (IS_DEMO) {
      const result = demo.getStudents({ limit: 10_000 });
      students = result.data;
    } else {
      const { data, error } = await getDb()
        .from("students")
        .select("*")
        .order("name");
      if (error) throw error;
      students = data;
    }

    // FIX: stream CSV inline instead of redirecting
    const header = "Name,Roll Number,Room,Contact,Email,Status,Joined\r\n";
    const rows = students
      .map((s) =>
        [
          `"${(s.name        || "").replace(/"/g, '""')}"`,
          s.roll_number  || "",
          s.room_number  || "",
          s.contact      || "",
          s.email        || "",
          s.status       || "",
          (s.created_at  || "").slice(0, 10),
        ].join(",")
      )
      .join("\r\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="students.csv"'
    );
    return res.send(header + rows);
  } catch (err) {
    console.error("[GET /students/export/csv]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /api/students/:id ─────────────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (IS_DEMO) {
      const student = demo.getStudentById(id);
      if (!student) return res.status(404).json({ error: "Student not found" });
      return res.json(student);
    }

    const { data, error } = await getDb()
      .from("students")
      .select("*")
      .eq("id", id)
      .single();

    if (error) return res.status(404).json({ error: "Student not found" });
    return res.json(data);
  } catch (err) {
    console.error("[GET /students/:id]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /api/students ────────────────────────────────────────────────────────
router.post("/", async (req, res) => {
  try {
    const { name, roll_number, room_id, contact, email, status } = req.body;

    if (!name || !roll_number) {
      return res
        .status(400)
        .json({ error: "name and roll_number are required" });
    }

    if (IS_DEMO) {
      const student = demo.createStudent({
        name,
        roll_number,
        room_id,
        contact,
        email,
        status,
      });
      return res.status(201).json(student);
    }

    const { data, error } = await getDb()
      .from("students")
      .insert([
        {
          name,
          roll_number,
          room_id:  room_id  || null,
          contact:  contact  || null,
          email:    email    || null,
          status:   status   || "active",
        },
      ])
      .select()
      .single();

    if (error) throw error;
    return res.status(201).json(data);
  } catch (err) {
    console.error("[POST /students]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── PATCH /api/students/:id ───────────────────────────────────────────────────
router.patch("/:id", async (req, res) => {
  try {
    const { id }   = req.params;
    const fields   = req.body;

    if (!fields || Object.keys(fields).length === 0) {
      return res.status(400).json({ error: "No fields to update" });
    }

    if (IS_DEMO) {
      const student = demo.updateStudent(id, fields);
      if (!student)
        return res.status(404).json({ error: "Student not found" });
      return res.json(student);
    }

    const { data, error } = await getDb()
      .from("students")
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .single();

    if (error) return res.status(404).json({ error: "Student not found" });
    return res.json(data);
  } catch (err) {
    console.error("[PATCH /students/:id]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ── DELETE /api/students/:id ──────────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (IS_DEMO) {
      const ok = demo.deleteStudent(id);
      if (!ok) return res.status(404).json({ error: "Student not found" });
      return res.status(204).end();
    }

    const { error } = await getDb()
      .from("students")
      .delete()
      .eq("id", id);

    if (error) return res.status(404).json({ error: "Student not found" });
    return res.status(204).end();
  } catch (err) {
    console.error("[DELETE /students/:id]", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
