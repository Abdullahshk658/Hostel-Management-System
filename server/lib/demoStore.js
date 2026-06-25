"use strict";
/**
 * demoStore.js
 * ────────────────────────────────────────────────────────────────────────────
 * In-memory demo data used when DEMO_MODE=true or SUPABASE_URL is missing.
 * All collections are mutable so POST / PATCH / DELETE work in demo sessions.
 *
 * CHANGES vs original:
 *  - Added DEMO_ROOMS array + getRooms / getRoomById / createRoom /
 *    updateRoom / deleteRoom helpers (rooms were missing entirely).
 *  - All helpers now mutate the in-memory array so write ops persist for the
 *    lifetime of the Node process.
 *  - Added upsertAttendance so POST /api/attendance works in demo.
 *  - Added getStats() for dashboard widget.
 * ────────────────────────────────────────────────────────────────────────────
 */

// uuid v4 without external dep (crypto available in Node 14+)
const { randomUUID } = require("crypto");

function now() {
  return new Date().toISOString();
}
const TODAY = new Date().toISOString().slice(0, 10);

// ── Rooms ────────────────────────────────────────────────────────────────────
let demoRooms = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    room_number: "A-101",
    capacity: 4,
    floor_number: 1,
    block: "A",
    is_occupied: true,
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-01T00:00:00.000Z",
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    room_number: "A-102",
    capacity: 2,
    floor_number: 1,
    block: "A",
    is_occupied: true,
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-01T00:00:00.000Z",
  },
  {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    room_number: "B-201",
    capacity: 3,
    floor_number: 2,
    block: "B",
    is_occupied: false,
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-01T00:00:00.000Z",
  },
  {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    room_number: "B-202",
    capacity: 2,
    floor_number: 2,
    block: "B",
    is_occupied: false,
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-01T00:00:00.000Z",
  },
  {
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    room_number: "C-301",
    capacity: 3,
    floor_number: 3,
    block: "C",
    is_occupied: false,
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-01T00:00:00.000Z",
  },
];

function getRooms({ search, block, is_occupied, page = 1, limit = 20 } = {}) {
  let results = [...demoRooms];
  if (search) {
    const s = search.toLowerCase();
    results = results.filter((r) => r.room_number.toLowerCase().includes(s));
  }
  if (block !== undefined && block !== "") {
    results = results.filter((r) => r.block === block);
  }
  if (is_occupied !== undefined) {
    results = results.filter((r) => r.is_occupied === is_occupied);
  }
  const total = results.length;
  const offset = (Number(page) - 1) * Number(limit);
  return { data: results.slice(offset, offset + Number(limit)), total };
}

function getRoomById(id) {
  return demoRooms.find((r) => r.id === id) || null;
}

function createRoom({ room_number, capacity, floor_number, block }) {
  const room = {
    id: randomUUID(),
    room_number,
    capacity: Number(capacity) || 2,
    floor_number: Number(floor_number) || 1,
    block: block || "A",
    is_occupied: false,
    created_at: now(),
    updated_at: now(),
  };
  demoRooms.push(room);
  return room;
}

function updateRoom(id, fields) {
  const idx = demoRooms.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  demoRooms[idx] = { ...demoRooms[idx], ...fields, updated_at: now() };
  return demoRooms[idx];
}

function deleteRoom(id) {
  const idx = demoRooms.findIndex((r) => r.id === id);
  if (idx === -1) return false;
  demoRooms.splice(idx, 1);
  return true;
}

// ── Students ─────────────────────────────────────────────────────────────────
let demoStudents = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Ali Hassan",
    roll_number: "2021-CS-001",
    room_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    room_number: "A-101",
    contact: "+92-300-1234567",
    email: "ali.hassan@university.edu.pk",
    status: "active",
    created_at: "2025-01-15T10:00:00.000Z",
    updated_at: "2025-01-15T10:00:00.000Z",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Usman Khan",
    roll_number: "2021-CS-002",
    room_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    room_number: "A-101",
    contact: "+92-301-2345678",
    email: "usman.khan@university.edu.pk",
    status: "active",
    created_at: "2025-01-15T10:30:00.000Z",
    updated_at: "2025-01-15T10:30:00.000Z",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Bilal Ahmed",
    roll_number: "2021-EE-001",
    room_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    room_number: "A-102",
    contact: "+92-302-3456789",
    email: "bilal.ahmed@university.edu.pk",
    status: "active",
    created_at: "2025-01-16T09:00:00.000Z",
    updated_at: "2025-01-16T09:00:00.000Z",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Hamza Malik",
    roll_number: "2022-CS-001",
    room_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    room_number: "A-102",
    contact: "+92-303-4567890",
    email: "hamza.malik@university.edu.pk",
    status: "active",
    created_at: "2025-01-17T08:00:00.000Z",
    updated_at: "2025-01-17T08:00:00.000Z",
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    name: "Zain Abbas",
    roll_number: "2022-ME-001",
    room_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    room_number: "B-201",
    contact: "+92-304-5678901",
    email: "zain.abbas@university.edu.pk",
    status: "inactive",
    created_at: "2025-02-01T11:00:00.000Z",
    updated_at: "2025-02-01T11:00:00.000Z",
  },
  {
    id: "66666666-6666-4666-8666-666666666666",
    name: "Omar Farooq",
    roll_number: "2022-ME-002",
    room_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    room_number: "B-201",
    contact: "+92-305-6789012",
    email: "omar.farooq@university.edu.pk",
    status: "active",
    created_at: "2025-02-10T09:00:00.000Z",
    updated_at: "2025-02-10T09:00:00.000Z",
  },
];

function getStudents({
  search,
  status,
  room_id,
  page = 1,
  limit = 20,
} = {}) {
  let results = [...demoStudents];
  if (search) {
    const s = search.toLowerCase();
    results = results.filter(
      (st) =>
        st.name.toLowerCase().includes(s) ||
        st.roll_number.toLowerCase().includes(s)
    );
  }
  if (status) results = results.filter((st) => st.status === status);
  if (room_id) results = results.filter((st) => st.room_id === room_id);
  const total = results.length;
  const offset = (Number(page) - 1) * Number(limit);
  return { data: results.slice(offset, offset + Number(limit)), total };
}

function getStudentById(id) {
  return demoStudents.find((s) => s.id === id) || null;
}

function createStudent({ name, roll_number, room_id, contact, email, status }) {
  const room = room_id ? getRoomById(room_id) : null;
  const student = {
    id: randomUUID(),
    name,
    roll_number,
    room_id: room_id || null,
    room_number: room ? room.room_number : null,
    contact: contact || null,
    email: email || null,
    status: status || "active",
    created_at: now(),
    updated_at: now(),
  };
  demoStudents.push(student);
  return student;
}

function updateStudent(id, fields) {
  const idx = demoStudents.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  if (fields.room_id) {
    const room = getRoomById(fields.room_id);
    fields.room_number = room ? room.room_number : null;
  }
  demoStudents[idx] = { ...demoStudents[idx], ...fields, updated_at: now() };
  return demoStudents[idx];
}

function deleteStudent(id) {
  const idx = demoStudents.findIndex((s) => s.id === id);
  if (idx === -1) return false;
  demoStudents.splice(idx, 1);
  return true;
}

// ── Attendance ────────────────────────────────────────────────────────────────
let demoAttendance = [
  {
    id: "a1000001-0000-4000-8000-000000000001",
    student_id: "11111111-1111-4111-8111-111111111111",
    student_name: "Ali Hassan",
    date: TODAY,
    status: "present",
    created_at: now(),
  },
  {
    id: "a1000001-0000-4000-8000-000000000002",
    student_id: "22222222-2222-4222-8222-222222222222",
    student_name: "Usman Khan",
    date: TODAY,
    status: "present",
    created_at: now(),
  },
  {
    id: "a1000001-0000-4000-8000-000000000003",
    student_id: "33333333-3333-4333-8333-333333333333",
    student_name: "Bilal Ahmed",
    date: TODAY,
    status: "absent",
    created_at: now(),
  },
  {
    id: "a1000001-0000-4000-8000-000000000004",
    student_id: "44444444-4444-4444-8444-444444444444",
    student_name: "Hamza Malik",
    date: TODAY,
    status: "present",
    created_at: now(),
  },
];

function getAttendance({
  date,
  student_id,
  status,
  search,
  page = 1,
  limit = 50,
} = {}) {
  let results = [...demoAttendance];
  if (date) results = results.filter((a) => a.date === date);
  if (student_id) results = results.filter((a) => a.student_id === student_id);
  if (status) results = results.filter((a) => a.status === status);
  if (search) {
    const s = search.toLowerCase();
    results = results.filter((a) =>
      a.student_name.toLowerCase().includes(s)
    );
  }
  const total = results.length;
  const offset = (Number(page) - 1) * Number(limit);
  return { data: results.slice(offset, offset + Number(limit)), total };
}

function upsertAttendance(student_id, date, status) {
  const existing = demoAttendance.find(
    (a) => a.student_id === student_id && a.date === date
  );
  if (existing) {
    existing.status = status;
    return existing;
  }
  const student = getStudentById(student_id);
  const record = {
    id: randomUUID(),
    student_id,
    student_name: student ? student.name : "Unknown",
    date,
    status,
    created_at: now(),
  };
  demoAttendance.push(record);
  return record;
}

// ── Gate Logs ─────────────────────────────────────────────────────────────────
let demoGateLogs = [
  {
    id: "gl000001",
    student_id: "11111111-1111-4111-8111-111111111111",
    student_name: "Ali Hassan",
    roll_number: "2021-CS-001",
    room_number: "A-101",
    action: "exit",
    timestamp: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  },
  {
    id: "gl000002",
    student_id: "22222222-2222-4222-8222-222222222222",
    student_name: "Usman Khan",
    roll_number: "2021-CS-002",
    room_number: "A-101",
    action: "entry",
    timestamp: new Date(Date.now() - 1 * 3_600_000).toISOString(),
  },
  {
    id: "gl000003",
    student_id: "44444444-4444-4444-8444-444444444444",
    student_name: "Hamza Malik",
    roll_number: "2022-CS-001",
    room_number: "A-102",
    action: "exit",
    timestamp: new Date(Date.now() - 30 * 60_000).toISOString(),
  },
];

function getGateLogs({ page = 1, limit = 50, student_id } = {}) {
  let results = [...demoGateLogs].sort(
    (a, b) => new Date(b.timestamp) - new Date(a.timestamp)
  );
  if (student_id)
    results = results.filter((g) => g.student_id === student_id);
  const total = results.length;
  const offset = (Number(page) - 1) * Number(limit);
  return { data: results.slice(offset, offset + Number(limit)), total };
}

function addGateLog(student_id) {
  const student = getStudentById(student_id);
  if (!student) return null;
  const lastLog = [...demoGateLogs]
    .filter((g) => g.student_id === student_id)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];
  const action =
    !lastLog || lastLog.action === "entry" ? "exit" : "entry";
  const log = {
    id: randomUUID(),
    student_id,
    student_name: student.name,
    roll_number: student.roll_number,
    room_number: student.room_number,
    action,
    timestamp: now(),
  };
  demoGateLogs.push(log);
  return log;
}

// ── Dashboard stats ───────────────────────────────────────────────────────────
function getStats() {
  const todayAtt = demoAttendance.filter((a) => a.date === TODAY);
  return {
    total_students: demoStudents.filter((s) => s.status === "active").length,
    total_rooms: demoRooms.length,
    occupied_rooms: demoRooms.filter((r) => r.is_occupied).length,
    vacant_rooms: demoRooms.filter((r) => !r.is_occupied).length,
    today_present: todayAtt.filter((a) => a.status === "present").length,
    today_absent: todayAtt.filter((a) => a.status === "absent").length,
    recent_gate_logs: [...demoGateLogs]
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
      .slice(0, 5),
  };
}

module.exports = {
  // rooms
  getRooms,
  getRoomById,
  createRoom,
  updateRoom,
  deleteRoom,
  // students
  getStudents,
  getStudentById,
  createStudent,
  updateStudent,
  deleteStudent,
  // attendance
  getAttendance,
  upsertAttendance,
  // gate logs
  getGateLogs,
  addGateLog,
  // dashboard
  getStats,
};
