const crypto = require("crypto");

const students = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Ayesha Khan", enrollmentNumber: "HST-2026-001", role: "student", photoUrl: null },
  { id: "22222222-2222-4222-8222-222222222222", name: "Bilal Ahmed", enrollmentNumber: "HST-2026-002", role: "student", photoUrl: null },
  { id: "33333333-3333-4333-8333-333333333333", name: "Sara Ali", enrollmentNumber: "HST-2026-003", role: "student", photoUrl: null },
  { id: "44444444-4444-4444-8444-444444444444", name: "Hassan Raza", enrollmentNumber: "HST-2026-004", role: "student", photoUrl: null },
];

const logs = [
  createLog(students[2], "Inside", 0.94, "main-gate", minutesAgo(8)),
  createLog(students[0], "Inside", 0.91, "main-gate", minutesAgo(24)),
  createLog(students[1], "Outside", 0.88, "main-gate", minutesAgo(41)),
];

function minutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60000).toISOString();
}

function createLog(student, status, confidenceScore, cameraId, timestamp = new Date().toISOString()) {
  return {
    id: crypto.randomUUID(),
    studentId: student.id,
    studentName: student.name,
    enrollmentNumber: student.enrollmentNumber,
    role: student.role,
    photoUrl: student.photoUrl,
    status,
    confidenceScore,
    cameraId,
    timestamp,
  };
}

function recordScan({ studentId, confidenceScore, cameraId, timestamp }) {
  const student = students.find((item) => item.id === studentId);
  if (!student) return null;

  const lastLog = logs
    .filter((log) => log.studentId === studentId)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];
  const status = !lastLog || lastLog.status === "Outside" ? "Inside" : "Outside";
  const log = createLog(
    student,
    status,
    confidenceScore ?? null,
    cameraId ?? "main-gate",
    timestamp ? new Date(timestamp).toISOString() : new Date().toISOString()
  );

  logs.unshift(log);
  return { log, student, previousStatus: lastLog?.status ?? null };
}

function todayLogs({ limit = 100, offset = 0 } = {}) {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const rows = logs
    .filter((log) => new Date(log.timestamp) >= todayStart)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  return {
    total: rows.length,
    logs: rows.slice(offset, offset + limit).map((log) => ({
      logId: log.id,
      status: log.status,
      timestamp: log.timestamp,
      confidenceScore: log.confidenceScore,
      cameraId: log.cameraId,
      studentId: log.studentId,
      studentName: log.studentName,
      enrollmentNumber: log.enrollmentNumber,
      photoUrl: log.photoUrl,
      role: log.role,
    })),
  };
}

function occupancy() {
  const latestByStudent = new Map();
  [...logs]
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .forEach((log) => {
      if (!latestByStudent.has(log.studentId)) latestByStudent.set(log.studentId, log);
    });

  const inside = [...latestByStudent.values()].filter((log) => log.status === "Inside").length;
  return { inside, outside: Math.max(0, students.length - inside) };
}

module.exports = { students, recordScan, todayLogs, occupancy };
