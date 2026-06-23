/**
 * server/routes/attendance.js
 *
 * Express router handling all /api/attendance/* endpoints.
 *
 * Routes:
 *   POST /api/attendance/gate-scan   ← called by the Python gate watcher
 *   GET  /api/attendance/today       ← called by the React dashboard on load
 *   GET  /api/attendance/occupancy   ← live Inside/Outside headcount
 */

const express = require("express");
const router = express.Router();
const supabase = require("../lib/supabaseClient");


// ─────────────────────────────────────────────────────────────
// MIDDLEWARE: Webhook Secret Validation
//
// The Python gate_watcher.py sends the X-Webhook-Secret header
// on every request. We reject anything without the correct secret
// to prevent unauthorized gate scan injection.
// ─────────────────────────────────────────────────────────────
function validateWebhookSecret(req, res, next) {
  const expectedSecret = process.env.WEBHOOK_SECRET;

  if (!expectedSecret) {
    // Dev mode: warn but allow through (remove this in production!)
    console.warn(
      "[Security] ⚠️  WEBHOOK_SECRET is not set. " +
      "All gate-scan requests are accepted. Set it in .env for production."
    );
    return next();
  }

  const providedSecret = req.headers["x-webhook-secret"];

  if (providedSecret !== expectedSecret) {
    console.warn(
      `[Security] Unauthorized gate-scan attempt from IP: ${req.ip} ` +
      `| Provided secret: ${providedSecret ? "****" + providedSecret.slice(-4) : "(none)"}`
    );
    return res.status(401).json({ error: "Unauthorized: invalid webhook secret" });
  }

  next();
}


// ═════════════════════════════════════════════════════════════
//   POST /api/attendance/gate-scan
//
//   Called by gate_watcher.py every time a student is recognised
//   at the camera after the cooldown period has expired.
//
//   Request body:
//     {
//       "studentId":      "uuid-of-student",         // required
//       "confidenceScore": 0.87,                     // 0.0–1.0
//       "cameraId":       "main-gate",               // optional
//       "timestamp":      "2024-01-15T10:30:00.000Z" // optional ISO string
//     }
//
//   Response 200:
//     {
//       "success": true,
//       "status": "Inside" | "Outside",
//       "studentName": "Jane Doe",
//       "logId": "uuid",
//       "timestamp": "2024-01-15T10:30:00Z"
//     }
// ═════════════════════════════════════════════════════════════
router.post("/gate-scan", validateWebhookSecret, async (req, res) => {
  const { studentId, confidenceScore, cameraId, timestamp } = req.body;

  // ── Input Validation ────────────────────────────────────────
  if (!studentId || typeof studentId !== "string") {
    return res.status(400).json({ error: "studentId is required and must be a string" });
  }

  // Basic UUID v4 format check (prevents SQL injection via malformed IDs)
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!UUID_REGEX.test(studentId)) {
    return res.status(400).json({ error: "studentId must be a valid UUID v4" });
  }

  if (confidenceScore !== undefined && (confidenceScore < 0 || confidenceScore > 1)) {
    return res.status(400).json({ error: "confidenceScore must be between 0 and 1" });
  }

  try {
    // ── Step 1: Fetch student from database ─────────────────────
    const { data: student, error: studentError } = await supabase
      .from("users")
      .select("id, name, role, room_id, enrollment_number")
      .eq("id", studentId)
      .eq("is_active", true)
      .single();

    if (studentError?.code === "PGRST116" || !student) {
      // PGRST116 = no rows returned (student doesn't exist or is inactive)
      console.warn(`[Gate Scan] Unknown or inactive studentId: ${studentId}`);
      return res.status(404).json({
        error: "Student not found. Ensure the studentId exists in the users table and is_active = true.",
      });
    }

    if (studentError) {
      console.error("[Gate Scan] Error fetching student:", studentError);
      return res.status(500).json({ error: "Database error while fetching student" });
    }

    // ── Step 2: Fetch student's most recent attendance log ──────
    const { data: lastLog, error: logError } = await supabase
      .from("attendance_logs")
      .select("id, status, timestamp")
      .eq("user_id", studentId)
      .order("timestamp", { ascending: false })
      .limit(1)
      .maybeSingle(); // Returns null (not error) if no rows exist

    if (logError) {
      console.error("[Gate Scan] Error fetching last log:", logError);
      return res.status(500).json({ error: "Database error while fetching attendance history" });
    }

    // ── Step 3: Determine entry or exit ─────────────────────────
    //
    // Toggle logic:
    //   No previous log → first time ever → status: 'Inside' (entering)
    //   Last status 'Outside'             → they are entering → 'Inside'
    //   Last status 'Inside'              → they are leaving  → 'Outside'
    //
    const newStatus = (!lastLog || lastLog.status === "Outside") ? "Inside" : "Outside";

    // ── Step 4: Insert new attendance log ───────────────────────
    const logTimestamp = timestamp
      ? new Date(timestamp).toISOString()
      : new Date().toISOString();

    const { data: newLog, error: insertError } = await supabase
      .from("attendance_logs")
      .insert({
        user_id: studentId,
        status: newStatus,
        confidence_score: confidenceScore ?? null,
        camera_id: cameraId ?? "main-gate",
        timestamp: logTimestamp,
        ip_address: req.ip,
      })
      .select("id, status, timestamp")
      .single();

    if (insertError) {
      console.error("[Gate Scan] Failed to insert log:", insertError);
      return res.status(500).json({ error: "Failed to record attendance in database" });
    }

    // ── Step 5: Broadcast real-time event via Socket.io ─────────
    //
    // req.app.get('io') retrieves the Socket.io instance attached
    // in server/index.js via: app.set('io', io)
    //
    const io = req.app.get("io");

    const eventPayload = {
      logId: newLog.id,
      studentId: student.id,
      studentName: student.name,
      enrollmentNumber: student.enrollment_number ?? null,
      status: newStatus,
      confidenceScore: confidenceScore ?? null,
      cameraId: cameraId ?? "main-gate",
      timestamp: newLog.timestamp,
      previousStatus: lastLog?.status ?? null,
    };

    // 'gate-scan' is the event name the React component listens for
    io.emit("gate-scan", eventPayload);

    console.log(
      `[Gate Scan] ✅  ${student.name} (${studentId.slice(0, 8)}…) ` +
      `→ ${newStatus}  |  confidence: ${confidenceScore ? (confidenceScore * 100).toFixed(1) + "%" : "N/A"} ` +
      `|  prev: ${lastLog?.status ?? "none"}`
    );

    // ── Step 6: Respond to the Python script ────────────────────
    return res.status(200).json({
      success: true,
      status: newStatus,
      studentName: student.name,
      logId: newLog.id,
      timestamp: newLog.timestamp,
    });

  } catch (err) {
    console.error("[Gate Scan] Unhandled exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});


// ═════════════════════════════════════════════════════════════
//   GET /api/attendance/today
//
//   Returns all attendance logs for the current calendar day.
//   Called by the React dashboard on initial mount to hydrate
//   the feed before Socket.io events start arriving.
//
//   Query params:
//     ?limit=100    (default: 100, max: 500)
//     ?offset=0     (for pagination)
// ═════════════════════════════════════════════════════════════
router.get("/today", async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 100, 500);
    const offset = parseInt(req.query.offset) || 0;

    // Start of today in UTC (Supabase stores timestamps in UTC)
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const { data, error, count } = await supabase
      .from("attendance_logs")
      .select(
        `
        id,
        status,
        timestamp,
        confidence_score,
        camera_id,
        users!inner (
          id,
          name,
          role,
          enrollment_number,
          photo_url
        )
      `,
        { count: "exact" }
      )
      .gte("timestamp", todayStart.toISOString())
      .order("timestamp", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error("[Attendance Today] Query error:", error);
      return res.status(500).json({ error: "Failed to fetch today's attendance" });
    }

    // Flatten the join for easier consumption on the frontend
    const logs = (data ?? []).map((log) => ({
      logId: log.id,
      status: log.status,
      timestamp: log.timestamp,
      confidenceScore: log.confidence_score,
      cameraId: log.camera_id,
      studentId: log.users.id,
      studentName: log.users.name,
      enrollmentNumber: log.users.enrollment_number,
      photoUrl: log.users.photo_url,
      role: log.users.role,
    }));

    return res.status(200).json({
      success: true,
      total: count,
      limit,
      offset,
      logs,
    });
  } catch (err) {
    console.error("[Attendance Today] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});


// ═════════════════════════════════════════════════════════════
//   GET /api/attendance/occupancy
//
//   Returns the current headcount of students inside vs outside.
//   Uses the get_current_occupancy() PostgreSQL function defined
//   in schema.sql.
//
//   Response:
//     { "inside": 42, "outside": 108 }
// ═════════════════════════════════════════════════════════════
router.get("/occupancy", async (req, res) => {
  try {
    const { data, error } = await supabase.rpc("get_current_occupancy");

    if (error) {
      console.error("[Occupancy] RPC error:", error);
      // Graceful fallback: return zeroes so the dashboard still renders
      return res.status(200).json({ inside: 0, outside: 0, error: error.message });
    }

    // Supabase RPC returns an array even for single-row functions
    const result = Array.isArray(data) ? data[0] : data;

    return res.status(200).json({
      inside: result?.inside ?? 0,
      outside: result?.outside ?? 0,
    });
  } catch (err) {
    console.error("[Occupancy] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});


module.exports = router;
