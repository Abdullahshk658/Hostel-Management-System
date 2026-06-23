/**
 * server/routes/students.js
 *
 * Express router handling all /api/students/* endpoints.
 *
 * Endpoints:
 *   GET    /api/students?search=&role=&is_active=&room_id=&limit=&offset=
 *   POST   /api/students
 *   PATCH  /api/students/:id
 *   POST   /api/students/:id/activate
 *   POST   /api/students/:id/deactivate
 *   POST   /api/students/:id/assign-room
 *
 * Note:
 * - For simplicity Phase C focuses on student CRUD + room assignment.
 * - `face_encoding_data` is accepted only if provided by the client; otherwise it is left unchanged.
 */

const express = require("express");
const router = express.Router();
const supabase = require("../lib/supabaseClient");

const { logAudit } = require("../lib/auditLogger");
const { notifyAction } = require("../lib/notifications");

function jsonError(res, statusCode, message) {
  return res.status(statusCode).json({ error: message });
}

function asBool(v, fallback = undefined) {
  if (v === undefined || v === null) return fallback;
  if (v === true || v === false) return v;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "true") return true;
    if (s === "false") return false;
  }
  return fallback;
}

function cleanString(v) {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s.length ? s : undefined;
}

router.get("/", async (req, res) => {
  try {
    const {
      search,
      role,
      is_active,
      room_id,
      limit: limitRaw,
      offset: offsetRaw,
    } = req.query;

    const limit = Math.min(parseInt(limitRaw, 50) || 50, 500);
    const offset = Math.max(parseInt(offsetRaw, 10) || 0, 0);

    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");

    let query = supabase
      .from("users")
      .select(
        "id, name, email, phone, role, room_id, enrollment_number, photo_url, is_active, created_at, updated_at",
        { count: "exact" }
      )
      .order("created_at", { ascending: false });

    if (role && typeof role === "string") query = query.eq("role", role);
    const activeBool = asBool(is_active, undefined);
    if (activeBool !== undefined) query = query.eq("is_active", activeBool);

    if (room_id && typeof room_id === "string") query = query.eq("room_id", room_id);

    if (search && typeof search === "string" && search.trim()) {
      const s = search.trim();
      query = query.or(`name.ilike.%${s}%,enrollment_number.ilike.%${s}%`);
    }

    query = query.range(offset, offset + limit - 1);

    const { data, error, count } = await query;

    if (error) {
      console.error("[Students GET] Query error:", error);
      return res.status(500).json({ error: "Failed to fetch students" });
    }

    return res.status(200).json({
      success: true,
      total: count ?? (data?.length ?? 0),
      limit,
      offset,
      students: data ?? [],
    });
  } catch (err) {
    console.error("[Students GET] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/", async (req, res) => {
  try {
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");

    const {
      name,
      email,
      phone,
      role,
      room_id,
      enrollment_number,
      photo_url,
      face_encoding_data,
      is_active,
    } = req.body ?? {};

    if (!name || typeof name !== "string") return jsonError(res, 400, "name is required (string).");
    if (!role || typeof role !== "string") return jsonError(res, 400, "role is required (student/warden/admin).");
    if (!enrollment_number || typeof enrollment_number !== "string")
      return jsonError(res, 400, "enrollment_number is required (string).");

    const payload = {
      name: name.trim(),
      email: cleanString(email),
      phone: cleanString(phone),
      role,
      room_id: room_id === null ? null : room_id,
      enrollment_number: enrollment_number.trim(),
      photo_url: cleanString(photo_url),
      face_encoding_data: face_encoding_data ?? undefined,
      is_active: is_active === undefined ? true : asBool(is_active, true),
    };

    const { data, error } = await supabase
      .from("users")
      .insert(payload)
      .select(
        "id, name, email, phone, role, room_id, enrollment_number, photo_url, is_active, created_at, updated_at"
      )
      .single();

    if (error) {
      console.error("[Students POST] error:", error);
      return jsonError(res, 409, error.message || "Failed to create student (check unique constraints).");
    }

    await logAudit({
      action: "student_create",
      entityType: "users",
      entityId: data?.id,
      actorUserId: null,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name, room_id: data?.room_id, role: data?.role },
    });

    await notifyAction({
      type: "student_create",
      actorUserId: null,
      entityType: "users",
      entityId: data?.id,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name, room_id: data?.room_id, role: data?.role },
    });

    return res.status(201).json({ success: true, student: data });
  } catch (err) {
    console.error("[Students POST] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");

    const { id } = req.params;
    const {
      name,
      email,
      phone,
      role,
      room_id,
      enrollment_number,
      photo_url,
      face_encoding_data,
      is_active,
    } = req.body ?? {};

    const payload = {};
    if (name !== undefined) payload.name = String(name).trim();
    if (email !== undefined) payload.email = cleanString(email);
    if (phone !== undefined) payload.phone = cleanString(phone);
    if (role !== undefined) payload.role = role;
    if (room_id !== undefined) payload.room_id = room_id === null ? null : room_id;
    if (enrollment_number !== undefined)
      payload.enrollment_number = cleanString(enrollment_number);
    if (photo_url !== undefined) payload.photo_url = cleanString(photo_url);
    if (face_encoding_data !== undefined) payload.face_encoding_data = face_encoding_data;
    if (is_active !== undefined) payload.is_active = asBool(is_active, undefined);

    if (!Object.keys(payload).length) return jsonError(res, 400, "No fields provided for update.");

    const { data, error } = await supabase
      .from("users")
      .update(payload)
      .eq("id", id)
      .select(
        "id, name, email, phone, role, room_id, enrollment_number, photo_url, is_active, created_at, updated_at"
      )
      .single();

    if (error) {
      console.error("[Students PATCH] error:", error);
      return jsonError(res, 500, "Failed to update student");
    }

    await logAudit({
      action: "student_update",
      entityType: "users",
      entityId: data?.id,
      actorUserId: null,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name, room_id: data?.room_id, role: data?.role },
    });

    await notifyAction({
      type: "student_update",
      actorUserId: null,
      entityType: "users",
      entityId: data?.id,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name, room_id: data?.room_id, role: data?.role },
    });

    return res.status(200).json({ success: true, student: data });
  } catch (err) {
    console.error("[Students PATCH] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/:id/activate", async (req, res) => {
  try {
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");
    const { id } = req.params;

    const { data, error } = await supabase
      .from("users")
      .update({ is_active: true })
      .eq("id", id)
      .select("id, name, is_active")
      .single();

    if (error) return jsonError(res, 500, "Failed to activate student");

    await logAudit({
      action: "student_activate",
      entityType: "users",
      entityId: data?.id,
      actorUserId: null,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name },
    });

    await notifyAction({
      type: "student_activate",
      actorUserId: null,
      entityType: "users",
      entityId: data?.id,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name },
    });

    return res.status(200).json({ success: true, student: data });
  } catch (err) {
    console.error("[Students ACTIVATE] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/:id/deactivate", async (req, res) => {
  try {
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");
    const { id } = req.params;

    const { data, error } = await supabase
      .from("users")
      .update({ is_active: false })
      .eq("id", id)
      .select("id, name, is_active")
      .single();

    if (error) return jsonError(res, 500, "Failed to deactivate student");

    await logAudit({
      action: "student_deactivate",
      entityType: "users",
      entityId: data?.id,
      actorUserId: null,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name },
    });

    await notifyAction({
      type: "student_deactivate",
      actorUserId: null,
      entityType: "users",
      entityId: data?.id,
      ip: null,
      metadata: { studentId: data?.id, name: data?.name },
    });

    return res.status(200).json({ success: true, student: data });
  } catch (err) {
    console.error("[Students DEACTIVATE] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/:id/assign-room", async (req, res) => {
  try {
    if (!supabase) return jsonError(res, 500, "Supabase is not configured.");
    const { id } = req.params;
    const { room_id } = req.body ?? {};

    if (room_id === undefined) return jsonError(res, 400, "room_id is required.");
    if (room_id === null) {
      // allow unassign
    }

    const payload = { room_id: room_id ?? null };

    const { data, error } = await supabase
      .from("users")
      .update(payload)
      .eq("id", id)
      .select(
        "id, name, role, room_id, enrollment_number, is_active, updated_at"
      )
      .single();

    if (error) {
      console.error("[Students ASSIGN-ROOM] error:", error);
      return jsonError(res, 500, "Failed to assign room");
    }

    await logAudit({
      action: "student_assign_room",
      entityType: "users",
      entityId: data?.id,
      actorUserId: null,
      ip: null,
      metadata: { studentId: data?.id, room_id: data?.room_id },
    });

    await notifyAction({
      type: "student_assign_room",
      actorUserId: null,
      entityType: "users",
      entityId: data?.id,
      ip: null,
      metadata: { studentId: data?.id, room_id: data?.room_id },
    });

    return res.status(200).json({ success: true, student: data });
  } catch (err) {
    console.error("[Students ASSIGN-ROOM] Exception:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
