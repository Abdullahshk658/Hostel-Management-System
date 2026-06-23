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
const demoStore = require("../lib/demoStore");

const { logAudit } = require("../lib/auditLogger");
const { notifyAction } = require("../lib/notifications");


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
    if (!supabase) {
      const result = demoStore.recordScan({ studentId, confidenceScore, cameraId, timestamp });

      if (!result) {
        return res.status(404).json({
          error: "Student not found in local demo data.",
          demoStudentIds: demoStore.students.map((student) => ({
            studentId: student.id,
            studentName: student.name,
          })),
        });
      }

      const { log, student, previousStatus } = result;
      req.app.get("io")?.emit("gate-scan", {
        logId: log.id,
        studentId: student.id,
        studentName: student.name,
        enrollmentNumber: student.enrollmentNumber,
        status: log.status,
        confidenceScore: log.confidenceScore,
        cameraId: log.cameraId,
        timestamp: log.timestamp,
        previousStatus,
      });

      return res.status(200).json({
        success: true,
        source: "demo",
        status: log.status,
        studentName: student.name,
        logId: log.id,
        timestamp: log.timestamp,
      });
    }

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

    // ── Step Audit/Notification: record operational events ──────
    await logAudit({
      action: "gate_scan",
      entityType: "attendance_logs",
      entityId: newLog?.id,
      actorUserId: null,
      ip: req.ip,
      metadata: {
        status: newStatus,
        confidenceScore: confidenceScore ?? null,
        cameraId: cameraId ?? "main-gate",
      },
    });

    await notifyAction({
      type: "gate_scan",
      actorUserId: null,
      entityType: "attendance_logs",
      entityId: newLog?.id,
      ip: req.ip,
      metadata: {
        studentId: student?.id,
        studentName: student?.name,
        status: newStatus,
        confidenceScore: confidenceScore ?? null,
        cameraId: cameraId ?? "main-gate",
      },
    });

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

router.post("/demo-scan", async (req, res) => {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SCANS !== "true") {
    return res.status(403).json({ error: "Demo scans are disabled in production." });
  }

  const student = demoStore.students[Math.floor(Math.random() * demoStore.students.length)];
  const result = demoStore.recordScan({
    studentId: student.id,
    confidenceScore: Number((0.86 + Math.random() * 0.12).toFixed(2)),
    cameraId: "dashboard-demo",
  });

  if (!result) {
    return res.status(500).json({ error: "Unable to create demo scan." });
  }

  const { log, previousStatus } = result;

  await logAudit({
    action: "gate_scan_demo",
    entityType: "attendance_logs",
    entityId: log?.id,
    actorUserId: null,
    ip: req.ip,
    metadata: {
      status: log?.status,
      confidenceScore: log?.confidenceScore ?? null,
      cameraId: log?.cameraId ?? null,
    },
  });

  await notifyAction({
    type: "gate_scan_demo",
    actorUserId: null,
    entityType: "attendance_logs",
    entityId: log?.id,
    ip: req.ip,
    metadata: {
      studentId: log?.userId,
      studentName: log?.studentName,
      status: log?.status,
      confidenceScore: log?.confidenceScore ?? null,
      cameraId: log?.cameraId ?? null,
    },
  });

  const eventPayload = {
    logId: log.id,
    studentId: student.id,
    studentName: student.name,
    enrollmentNumber: student.enrollmentNumber,
    status: log.status,
    confidenceScore: log.confidenceScore,
    cameraId: log.cameraId,
    timestamp: log.timestamp,
    previousStatus,
  };

  req.app.get("io")?.emit("gate-scan", eventPayload);

  return res.status(200).json({
    success: true,
    source: "demo",
    ...eventPayload,
  });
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

    if (!supabase) {
      const result = demoStore.todayLogs({ limit, offset });
      return res.status(200).json({
        success: true,
        source: "demo",
        total: result.total,
        limit,
        offset,
        logs: result.logs,
      });
    }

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
/**
 * ═════════════════════════════════════════════════════════════
 *   GET /api/attendance
 *
 *   Expanded attendance history endpoint (Phase B).
 *
 *   Supports:
 *     ?from=ISO&to=ISO
 *     ?status=Inside|Outside
 *     ?search=string (matches user name or enrollment_number)
 *     ?limit=50&offset=0
 *     ?export=csv  (returns CSV file; ignores limit/offset unless provided)
 *
 *   Response:
 *     {
 *       success: true,
 *       total: number,
 *       limit: number,
 *       offset: number,
 *       logs: Array<{
 *          logId, status, timestamp, confidenceScore, cameraId,
 *          studentId, studentName, enrollmentNumber, photoUrl, role
 *       }>
 *     }
 * ═════════════════════════════════════════════════════════════
 */
router.get("/", async (req, res) => {
  try {
    const {
      from,
      to,
      status,
      search,
      limit: limitRaw,
      offset: offsetRaw,
      export: exportMode,
    } = req.query;

    const limit = Math.min(parseInt(limitRaw) || 50, 500);
    const offset = Math.max(parseInt(offsetRaw) || 0, 0);

    const parseISO = (v) => {
      if (!v || typeof v !== "string") return null;
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) return null;
      return d.toISOString();
    };

    const fromIso = parseISO(from);
    const toIso = parseISO(to);

    const statusNormalized =
      typeof status === "string" && ["Inside", "Outside"].includes(status) ? status : null;

    const searchStr = typeof search === "string" && search.trim().length ? search.trim() : null;

    // Supabase query
    if (!supabase) {
      // Demo fallback: filter and slice in-memory
      const all = demoStore.todayLogs({ limit: 500, offset: 0 }).logs;

      let rows = all;
      if (fromIso) rows = rows.filter((l) => new Date(l.timestamp).toISOString() >= fromIso);
      if (toIso) rows = rows.filter((l) => new Date(l.timestamp).toISOString() <= toIso);
      if (statusNormalized) rows = rows.filter((l) => l.status === statusNormalized);
      if (searchStr) {
        const s = searchStr.toLowerCase();
        rows = rows.filter(
          (l) =>
            (l.studentName ?? "").toLowerCase().includes(s) ||
            (l.enrollmentNumber ?? "").toLowerCase().includes(s)
        );
      }

      const sliced = rows.slice(offset, offset + limit);
      const csv = exportMode === "csv";

      if (csv) {
        const header = [
          "logId",
          "status",
          "timestamp",
          "confidenceScore",
          "cameraId",
          "studentId",
          "studentName",
          "enrollmentNumber",
          "role",
        ].join(",");

        const lines = sliced.map((l) =>
          [
            l.logId,
            l.status,
            l.timestamp,
            l.confidenceScore ?? "",
            l.cameraId ?? "",
            l.studentId,
            `"${(l.studentName ?? "").replaceAll('"', '""')}"`,
            l.enrollmentNumber ?? "",
            l.role ?? "",
          ].join(",")
        );

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="attendance.csv"');
        res.status(200).send([header, ...lines].join("\n"));
        return;
      }

      return res.status(200).json({
        success: true,
        source: "demo",
        total: rows.length,
        limit,
        offset,
        logs: sliced,
      });
    }

    let query = supabase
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
      );

    if (fromIso) query = query.gte("timestamp", fromIso);
    if (toIso) query = query.lte("timestamp", toIso);

    if (statusNormalized) query = query.eq("status", statusNormalized);

    if (searchStr) {
      // Match both name and enrollment_number using OR
      query = query.or(`users.name.ilike.%${searchStr}%,users.enrollment_number.ilike.%${searchStr}%`);
    }

    query = query.order("timestamp", { ascending: false }).range(offset, offset + limit - 1);

    const { data, error, count } = await query;

    if (error) {
      console.error("[Attendance] Query error:", error);
      return res.status(500).json({ error: "Failed to fetch attendance history" });
    }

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

    if (exportMode === "csv") {
      const header = [
        "logId",
        "status",
        "timestamp",
        "confidenceScore",
        "cameraId",
        "studentId",
        "studentName",
        "enrollmentNumber",
        "role",
      ].join(",");

      const lines = logs.map((l) =>
        [
          l.logId,
          l.status,
          l.timestamp,
          l.confidenceScore ?? "",
          l.cameraId ?? "",
          l.studentId,
          `"${(l.studentName ?? "").replaceAll('"', '""')}"`,
          l.enrollmentNumber ?? "",
          l.role ?? "",
        ].join(",")
      );

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="attendance.csv"');
      res.status(200).send([header, ...lines].join("\n"));
      return;
    }

    return res.status(200).json({
      success: true,
      source: "live",
      total: count ?? logs.length,
      limit,
      offset,
      logs,
    });
  } catch (err) {
    console.error("[Attendance] Exception:", err);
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
    if (!supabase) {
      return res.status(200).json({ ...demoStore.occupancy(), source: "demo" });
    }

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


/**
 * Phase D — Export endpoints (stubs).
 * Attendance CSV is backed by the main /api/attendance export=csv implementation.
 */
router.get("/export/attendance.csv", async (req, res) => {
  // Proxy/redirect to existing CSV exporter to avoid duplicating CSV logic.
  const params = new URLSearchParams();

  // Keep supported filters if provided by the caller.
  for (const key of ["from", "to", "status", "search", "limit", "offset"]) {
    if (req.query[key] !== undefined) params.set(key, String(req.query[key]));
  }

  params.set("export", "csv");

  // This endpoint lives at /api/attendance/export/attendance.csv
  // Redirect to /api/attendance?…&export=csv (same router logic already exists).
  res.redirect(302, `/api/attendance?${params.toString()}`);
});

// Invoice export is intentionally not implemented yet.
router.get("/export/invoices.csv", async (_req, res) => {
  return res.status(501).json({ error: "Invoices CSV export not implemented yet" });
});

module.exports = router;
