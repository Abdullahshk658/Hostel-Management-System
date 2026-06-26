"use strict";
/**
 * demoStore.js
 * ─────────────────────────────────────────────────────────────
 * In-memory demo data store for development/testing when Supabase
 * is not available. Provides fallback implementations for all API
 * endpoints that require database access.
 */

// Demo students
const demoStudents = [
  { id: 1, name: "Ahmed Ali", email: "ahmed@example.com", room: "101" },
  { id: 2, name: "Fatima Hassan", email: "fatima@example.com", room: "102" },
  { id: 3, name: "Omar Khan", email: "omar@example.com", room: "103" },
];

// Demo attendance records
let demoAttendance = [
  {
    id: 1,
    student_id: 1,
    student_name: "Ahmed Ali",
    date: "2024-01-15",
    status: "present",
    created_at: "2024-01-15T09:00:00Z",
  },
  {
    id: 2,
    student_id: 2,
    student_name: "Fatima Hassan",
    date: "2024-01-15",
    status: "absent",
    created_at: "2024-01-15T09:00:00Z",
  },
  {
    id: 3,
    student_id: 3,
    student_name: "Omar Khan",
    date: "2024-01-15",
    status: "leave",
    created_at: "2024-01-15T09:00:00Z",
  },
];

/**
 * Get attendance records with optional filtering
 */
function getAttendance(filters = {}) {
  const {
    date,
    student_id,
    status,
    search,
    page = 1,
    limit = 50,
  } = filters;

  let result = [...demoAttendance];

  // Apply filters
  if (date) {
    result = result.filter((r) => r.date === date);
  }
  if (student_id) {
    result = result.filter((r) => r.student_id === parseInt(student_id, 10));
  }
  if (status) {
    result = result.filter((r) => r.status === status);
  }
  if (search) {
    const q = search.toLowerCase();
    result = result.filter((r) => r.student_name.toLowerCase().includes(q));
  }

  // Sort by date descending
  result.sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  // Pagination
  const offset = (page - 1) * limit;
  const data = result.slice(offset, offset + limit);

  return { data, total: result.length };
}

/**
 * Upsert an attendance record (create or update)
 */
function upsertAttendance(student_id, date, status) {
  const studentId = parseInt(student_id, 10);
  const student = demoStudents.find((s) => s.id === studentId);

  if (!student) {
    throw new Error(`Student with ID ${studentId} not found`);
  }

  // Find existing record
  const existingIndex = demoAttendance.findIndex(
    (r) => r.student_id === studentId && r.date === date
  );

  const record = {
    student_id: studentId,
    student_name: student.name,
    date,
    status,
    created_at: new Date().toISOString(),
  };

  if (existingIndex >= 0) {
    // Update existing
    demoAttendance[existingIndex] = { ...demoAttendance[existingIndex], ...record };
    return demoAttendance[existingIndex];
  } else {
    // Create new
    record.id = Math.max(...demoAttendance.map((r) => r.id || 0)) + 1;
    demoAttendance.push(record);
    return record;
  }
}

/**
 * Get all students
 */
function getStudents(filters = {}) {
  const { page = 1, limit = 50, search } = filters;
  let result = [...demoStudents];

  if (search) {
    const q = search.toLowerCase();
    result = result.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)
    );
  }

  const offset = (page - 1) * limit;
  const data = result.slice(offset, offset + limit);

  return { data, total: result.length };
}

/**
 * Get a single student by ID
 */
function getStudent(id) {
  return demoStudents.find((s) => s.id === parseInt(id, 10)) || null;
}

/**
 * Create a new student
 */
function createStudent(name, email, room) {
  const student = {
    id: Math.max(...demoStudents.map((s) => s.id || 0)) + 1,
    name,
    email,
    room,
  };
  demoStudents.push(student);
  return student;
}

/**
 * Update a student
 */
function updateStudent(id, updates) {
  const index = demoStudents.findIndex((s) => s.id === parseInt(id, 10));
  if (index < 0) return null;
  demoStudents[index] = { ...demoStudents[index], ...updates };
  return demoStudents[index];
}

/**
 * Delete a student
 */
function deleteStudent(id) {
  const index = demoStudents.findIndex((s) => s.id === parseInt(id, 10));
  if (index < 0) return false;
  demoStudents.splice(index, 1);
  return true;
}

module.exports = {
  getAttendance,
  upsertAttendance,
  getStudents,
  getStudent,
  createStudent,
  updateStudent,
  deleteStudent,
};
