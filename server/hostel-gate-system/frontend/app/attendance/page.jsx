"use client";
/**
 * app/attendance/page.jsx
 * ──────────────────────────────────────────────────────────────────────────────
 * Attendance management page (NEW – was missing from the project).
 * Features: date picker, list students for selected date, mark present /
 * absent / leave per student, bulk-mark all, search by name, CSV export.
 * ──────────────────────────────────────────────────────────────────────────────
 */

import { useState, useEffect } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

const STATUS_STYLES = {
  present: "bg-emerald-900/50 text-emerald-300 border-emerald-700",
  absent:  "bg-red-900/50    text-red-300    border-red-700",
  leave:   "bg-amber-900/50  text-amber-300  border-amber-700",
  "":      "bg-slate-700     text-slate-400  border-slate-600",
};

function StatusPill({ status }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
        STATUS_STYLES[status] || STATUS_STYLES[""]
      }`}
    >
      {status || "—"}
    </span>
  );
}

function StatusButton({ value, current, onClick, disabled }) {
  const active = current === value;
  const styles = {
    present: active
      ? "bg-emerald-600 text-white border-emerald-500"
      : "bg-slate-800 text-emerald-400 border-slate-600 hover:border-emerald-600",
    absent: active
      ? "bg-red-700 text-white border-red-500"
      : "bg-slate-800 text-red-400 border-slate-600 hover:border-red-600",
    leave: active
      ? "bg-amber-600 text-white border-amber-500"
      : "bg-slate-800 text-amber-400 border-slate-600 hover:border-amber-600",
  };
  return (
    <button
      onClick={() => onClick(value)}
      disabled={disabled}
      className={`px-2.5 py-1 text-xs rounded-md border font-medium transition-all disabled:opacity-40 ${styles[value]}`}
    >
      {value.charAt(0).toUpperCase() + value.slice(1)}
    </button>
  );
}

export default function AttendancePage() {
  // Today in YYYY-MM-DD
  const todayStr = new Date().toISOString().slice(0, 10);

  const [date,    setDate]    = useState(todayStr);
  const [search,  setSearch]  = useState("");
  const [records, setRecords] = useState([]); // attendance records for selected date
  const [students, setStudents] = useState([]); // all active students
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState({});   // { [studentId]: bool }
  const [error,   setError]   = useState("");

  // ── Fetch all active students (once) ─────────────────────────────────────
  useEffect(() => {
    fetch(`${API}/students?status=active&limit=500`)
      .then((r) => r.json())
      .then((j) => setStudents(j.data || []))
      .catch(() => setStudents([]));
  }, []);

  // ── Fetch attendance for selected date ───────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const res  = await fetch(`${API}/attendance?date=${date}&limit=500`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) setRecords(json.data || []);
      } catch (e) {
        if (!cancelled) setError("Failed to load attendance: " + e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [date]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  function getStatus(studentId) {
    const rec = records.find((r) => r.student_id === studentId);
    return rec ? rec.status : "";
  }

  async function markStudent(studentId, status) {
    setSaving((s) => ({ ...s, [studentId]: true }));
    try {
      const res = await fetch(`${API}/attendance`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ student_id: studentId, date, status }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const updated = await res.json();
      setRecords((prev) => {
        const idx = prev.findIndex(
          (r) => r.student_id === studentId && r.date === date
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = updated;
          return next;
        }
        return [...prev, updated];
      });
    } catch (e) {
      alert("Error: " + e.message);
    } finally {
      setSaving((s) => ({ ...s, [studentId]: false }));
    }
  }

  async function markAll(status) {
    const unmarked = displayed.filter((s) => !getStatus(s.id));
    if (unmarked.length === 0) {
      alert(`All displayed students already have an attendance status for ${date}.`);
      return;
    }
    for (const s of unmarked) {
      await markStudent(s.id, status);
    }
  }

  function exportCSV() {
    window.location.href = `${API}/attendance/export/csv?date=${date}`;
  }

  // ── Derived lists ─────────────────────────────────────────────────────────
  const displayed = search
    ? students.filter((s) =>
        s.name.toLowerCase().includes(search.toLowerCase()) ||
        s.roll_number.toLowerCase().includes(search.toLowerCase())
      )
    : students;

  const presentCount = records.filter((r) => r.status === "present" && r.date === date).length;
  const absentCount  = records.filter((r) => r.status === "absent"  && r.date === date).length;
  const leaveCount   = records.filter((r) => r.status === "leave"   && r.date === date).length;
  const markedCount  = presentCount + absentCount + leaveCount;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Attendance</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {markedCount} of {students.length} marked for {date}
          </p>
        </div>
        <button
          onClick={exportCSV}
          className="px-3 py-2 text-sm rounded-lg bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors self-start"
        >
          ⬇ Export CSV
        </button>
      </div>

      {/* Controls row */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        {/* Date picker */}
        <div className="flex items-center gap-2">
          <label className="text-sm text-slate-400 whitespace-nowrap">Date:</label>
          <input
            type="date"
            value={date}
            max={todayStr}
            onChange={(e) => setDate(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Search */}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter students…"
          className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />

        {/* Bulk mark */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 whitespace-nowrap">Mark all unmarked:</span>
          <button
            onClick={() => markAll("present")}
            className="px-2.5 py-1.5 text-xs rounded-lg bg-emerald-800/60 text-emerald-300 hover:bg-emerald-700/60 border border-emerald-700 transition-colors"
          >
            Present
          </button>
          <button
            onClick={() => markAll("absent")}
            className="px-2.5 py-1.5 text-xs rounded-lg bg-red-900/40 text-red-400 hover:bg-red-900/60 border border-red-700 transition-colors"
          >
            Absent
          </button>
        </div>
      </div>

      {/* Summary chips */}
      <div className="flex gap-3 mb-5">
        {[
          { label: "Present", count: presentCount, cls: "bg-emerald-900/30 text-emerald-300 border-emerald-800" },
          { label: "Absent",  count: absentCount,  cls: "bg-red-900/30    text-red-300    border-red-800" },
          { label: "Leave",   count: leaveCount,   cls: "bg-amber-900/30  text-amber-300  border-amber-800" },
          { label: "Unmarked", count: students.length - markedCount,
            cls: "bg-slate-800 text-slate-400 border-slate-700" },
        ].map(({ label, count, cls }) => (
          <div key={label} className={`border rounded-lg px-3 py-1.5 text-center min-w-[70px] ${cls}`}>
            <p className="text-lg font-bold leading-tight">{count}</p>
            <p className="text-xs opacity-80">{label}</p>
          </div>
        ))}
      </div>

      {error && (
        <div className="bg-red-900/40 border border-red-700 text-red-300 rounded-lg p-3 text-sm mb-4">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/60 border-b border-slate-700">
            <tr>
              {["Student", "Roll No", "Room", "Status", "Mark Attendance"].map((h) => (
                <th
                  key={h}
                  className="text-left px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wider"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="text-center py-12 text-slate-500">
                  Loading…
                </td>
              </tr>
            ) : displayed.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center py-12 text-slate-500">
                  No students found.
                </td>
              </tr>
            ) : (
              displayed.map((s) => {
                const status  = getStatus(s.id);
                const busy    = !!saving[s.id];
                return (
                  <tr
                    key={s.id}
                    className="border-b border-slate-700/50 hover:bg-slate-700/20 transition-colors"
                  >
                    <td className="px-4 py-3 font-medium text-white">{s.name}</td>
                    <td className="px-4 py-3 text-slate-300 font-mono text-xs">
                      {s.roll_number}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {s.room_number || "—"}
                    </td>
                    <td className="px-4 py-3">
                      {busy ? (
                        <span className="text-xs text-slate-500">saving…</span>
                      ) : (
                        <StatusPill status={status} />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1.5">
                        {["present", "absent", "leave"].map((v) => (
                          <StatusButton
                            key={v}
                            value={v}
                            current={status}
                            onClick={(val) => markStudent(s.id, val)}
                            disabled={busy}
                          />
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
