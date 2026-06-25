"use client";
/**
 * app/students/page.jsx
 * ──────────────────────────────────────────────────────────────────────────────
 * Students management page (NEW – was missing from the project).
 * Features: search, status filter, paginated table, add / edit / delete modals,
 * CSV export.
 * ──────────────────────────────────────────────────────────────────────────────
 */

import { useState, useEffect } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const PAGE_SIZE = 20;

function Badge({ status }) {
  const cls =
    status === "active"
      ? "bg-emerald-900/60 text-emerald-300 border border-emerald-700"
      : "bg-slate-700 text-slate-400 border border-slate-600";
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cls}`}>
      {status}
    </span>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-slate-800 border border-slate-700 rounded-xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white transition-colors text-xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function StudentForm({ initial = {}, onSave, onCancel, loading }) {
  const [form, setForm] = useState({
    name:        initial.name        || "",
    roll_number: initial.roll_number || "",
    room_number: initial.room_number || "",
    contact:     initial.contact     || "",
    email:       initial.email       || "",
    status:      initial.status      || "active",
  });

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const inputCls =
    "w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(form);
      }}
      className="space-y-3"
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Full Name *</label>
          <input
            required
            value={form.name}
            onChange={set("name")}
            placeholder="Ali Hassan"
            className={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Roll Number *</label>
          <input
            required
            value={form.roll_number}
            onChange={set("roll_number")}
            placeholder="2021-CS-001"
            className={inputCls}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Room</label>
          <input
            value={form.room_number}
            onChange={set("room_number")}
            placeholder="A-101"
            className={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Status</label>
          <select
            value={form.status}
            onChange={set("status")}
            className={inputCls}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>
      <div>
        <label className="block text-xs text-slate-400 mb-1">Email</label>
        <input
          type="email"
          value={form.email}
          onChange={set("email")}
          placeholder="ali@university.edu.pk"
          className={inputCls}
        />
      </div>
      <div>
        <label className="block text-xs text-slate-400 mb-1">Contact</label>
        <input
          value={form.contact}
          onChange={set("contact")}
          placeholder="+92-300-1234567"
          className={inputCls}
        />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-sm rounded-lg bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors"
        >
          {loading ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

export default function StudentsPage() {
  const [students, setStudents] = useState([]);
  const [total, setTotal]       = useState(0);
  const [page,  setPage]        = useState(1);
  const [search, setSearch]     = useState("");
  const [status, setStatus]     = useState("");
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");

  const [modal, setModal]       = useState(null); // null | "add" | "edit" | "delete"
  const [selected, setSelected] = useState(null);
  const [saving, setSaving]     = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          page,
          limit: PAGE_SIZE,
          ...(search && { search }),
          ...(status && { status }),
        });
        const res  = await fetch(`${API}/students?${params}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) {
          setStudents(json.data  || []);
          setTotal(json.total    || 0);
        }
      } catch (e) {
        if (!cancelled) setError("Failed to load students: " + e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [page, search, status]);

  async function handleSave(form) {
    setSaving(true);
    try {
      const url    = modal === "add"
        ? `${API}/students`
        : `${API}/students/${selected.id}`;
      const method = modal === "add" ? "POST" : "PATCH";
      const res    = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      setModal(null);
      fetchStudents();
    } catch (e) {
      alert("Error: " + e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    try {
      const res = await fetch(`${API}/students/${selected.id}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) throw new Error(`HTTP ${res.status}`);
      setModal(null);
      fetchStudents();
    } catch (e) {
      alert("Error: " + e.message);
    } finally {
      setSaving(false);
    }
  }

  function exportCSV() {
    window.location.href = `${API}/students/export/csv`;
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Students</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {total} student{total !== 1 ? "s" : ""} total
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={exportCSV}
            className="px-3 py-2 text-sm rounded-lg bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
          >
            ⬇ Export CSV
          </button>
          <button
            onClick={() => setModal("add")}
            className="px-3 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
          >
            + Add Student
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search by name or roll number…"
          className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {/* Table */}
      {error && (
        <div className="bg-red-900/40 border border-red-700 text-red-300 rounded-lg p-3 text-sm mb-4">
          {error}
        </div>
      )}

      <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/60 border-b border-slate-700">
            <tr>
              {["Name", "Roll No", "Room", "Contact", "Status", "Actions"].map(
                (h) => (
                  <th
                    key={h}
                    className="text-left px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wider"
                  >
                    {h}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={6}
                  className="text-center py-12 text-slate-500"
                >
                  Loading…
                </td>
              </tr>
            ) : students.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="text-center py-12 text-slate-500"
                >
                  No students found.{" "}
                  <button
                    className="underline text-indigo-400"
                    onClick={() => setModal("add")}
                  >
                    Add one
                  </button>
                </td>
              </tr>
            ) : (
              students.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-slate-700/50 hover:bg-slate-700/30 transition-colors"
                >
                  <td className="px-4 py-3 font-medium text-white">
                    {s.name}
                  </td>
                  <td className="px-4 py-3 text-slate-300 font-mono text-xs">
                    {s.roll_number}
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    {s.room_number || "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-300 text-xs">
                    {s.contact || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge status={s.status} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <button
                        onClick={() => {
                          setSelected(s);
                          setModal("edit");
                        }}
                        className="px-2 py-1 text-xs rounded bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => {
                          setSelected(s);
                          setModal("delete");
                        }}
                        className="px-2 py-1 text-xs rounded bg-red-900/50 text-red-400 hover:bg-red-900 transition-colors"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between mt-4">
        <p className="text-xs text-slate-500">
          Page {page} of {totalPages}
        </p>
        <div className="flex gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40 hover:bg-slate-700 transition-colors border border-slate-700"
          >
            ← Prev
          </button>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40 hover:bg-slate-700 transition-colors border border-slate-700"
          >
            Next →
          </button>
        </div>
      </div>

      {/* Modals */}
      {modal === "add" && (
        <Modal title="Add Student" onClose={() => setModal(null)}>
          <StudentForm
            onSave={handleSave}
            onCancel={() => setModal(null)}
            loading={saving}
          />
        </Modal>
      )}

      {modal === "edit" && selected && (
        <Modal title="Edit Student" onClose={() => setModal(null)}>
          <StudentForm
            initial={selected}
            onSave={handleSave}
            onCancel={() => setModal(null)}
            loading={saving}
          />
        </Modal>
      )}

      {modal === "delete" && selected && (
        <Modal title="Delete Student" onClose={() => setModal(null)}>
          <p className="text-slate-300 text-sm mb-4">
            Remove{" "}
            <span className="font-semibold text-white">{selected.name}</span>{" "}
            ({selected.roll_number})? This cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setModal(null)}
              className="px-4 py-2 text-sm rounded-lg bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleDelete}
              disabled={saving}
              className="px-4 py-2 text-sm rounded-lg bg-red-700 text-white hover:bg-red-600 disabled:opacity-60 transition-colors"
            >
              {saving ? "Deleting…" : "Delete"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
