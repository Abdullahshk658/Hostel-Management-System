"use client";
/**
 * app/rooms/page.jsx
 * ──────────────────────────────────────────────────────────────────────────────
 * Rooms management page (NEW – was missing from the project).
 * Features: search, occupied/vacant filter, block filter, cards grid,
 * add / edit / delete with capacity validated 1-20 (mirrors backend rule).
 * ──────────────────────────────────────────────────────────────────────────────
 */

import { useState, useEffect } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-slate-800 border border-slate-700 rounded-xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white text-xl leading-none"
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

function RoomForm({ initial = {}, onSave, onCancel, loading }) {
  const [form, setForm] = useState({
    room_number:  initial.room_number  || "",
    capacity:     initial.capacity     ?? 2,
    floor_number: initial.floor_number ?? 1,
    block:        initial.block        || "A",
    is_occupied:  initial.is_occupied  ?? false,
  });
  const [capError, setCapError] = useState("");

  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
    if (k === "capacity") setCapError("");
  };

  const inputCls =
    "w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500";

  function handleSubmit(e) {
    e.preventDefault();
    const cap = parseInt(form.capacity, 10);
    if (isNaN(cap) || cap < 1 || cap > 20) {
      setCapError("Capacity must be between 1 and 20");
      return;
    }
    onSave({ ...form, capacity: cap, floor_number: parseInt(form.floor_number, 10) || 1 });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Room Number *</label>
          <input
            required
            value={form.room_number}
            onChange={set("room_number")}
            placeholder="A-101"
            className={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Block</label>
          <select value={form.block} onChange={set("block")} className={inputCls}>
            {["A", "B", "C", "D"].map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">
            Capacity (1–20) *
          </label>
          <input
            type="number"
            min={1}
            max={20}
            value={form.capacity}
            onChange={set("capacity")}
            className={`${inputCls} ${capError ? "border-red-500" : ""}`}
          />
          {capError && (
            <p className="text-xs text-red-400 mt-1">{capError}</p>
          )}
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Floor</label>
          <input
            type="number"
            min={1}
            value={form.floor_number}
            onChange={set("floor_number")}
            className={inputCls}
          />
        </div>
      </div>
      <label className="flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={form.is_occupied}
          onChange={set("is_occupied")}
          className="w-4 h-4 accent-indigo-500"
        />
        <span className="text-sm text-slate-300">Mark as occupied</span>
      </label>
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

function RoomCard({ room, onEdit, onDelete }) {
  const occupied = room.is_occupied;
  return (
    <div
      className={`relative bg-slate-800/70 border rounded-xl p-4 hover:border-slate-500 transition-colors ${
        occupied ? "border-amber-700/60" : "border-slate-700"
      }`}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <p className="text-lg font-bold text-white">{room.room_number}</p>
          <p className="text-xs text-slate-400">
            Block {room.block} · Floor {room.floor_number}
          </p>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
            occupied
              ? "bg-amber-900/40 text-amber-300 border-amber-700"
              : "bg-emerald-900/40 text-emerald-300 border-emerald-700"
          }`}
        >
          {occupied ? "Occupied" : "Vacant"}
        </span>
      </div>
      <p className="text-sm text-slate-400">
        Capacity: <span className="text-white font-medium">{room.capacity}</span>
      </p>
      <div className="flex gap-2 mt-4">
        <button
          onClick={() => onEdit(room)}
          className="flex-1 px-2 py-1.5 text-xs rounded-lg bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
        >
          Edit
        </button>
        <button
          onClick={() => onDelete(room)}
          className="flex-1 px-2 py-1.5 text-xs rounded-lg bg-red-900/40 text-red-400 hover:bg-red-900/70 transition-colors"
        >
          Delete
        </button>
      </div>
    </div>
  );
}

export default function RoomsPage() {
  const [rooms,   setRooms]   = useState([]);
  const [total,   setTotal]   = useState(0);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState("");

  const [search,     setSearch]     = useState("");
  const [block,      setBlock]      = useState("");
  const [isOccupied, setIsOccupied] = useState("");
  const [page,       setPage]       = useState(1);
  const PAGE_SIZE = 20;

  const [modal,    setModal]    = useState(null); // null | "add" | "edit" | "delete"
  const [selected, setSelected] = useState(null);
  const [saving,   setSaving]   = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          page,
          limit: PAGE_SIZE,
          ...(search     && { search }),
          ...(block      && { block }),
          ...(isOccupied && { is_occupied: isOccupied }),
        });
        const res  = await fetch(`${API}/rooms?${params}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) {
          setRooms(json.data  || []);
          setTotal(json.total || 0);
        }
      } catch (e) {
        if (!cancelled) setError("Failed to load rooms: " + e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [page, search, block, isOccupied]);

  async function handleSave(form) {
    setSaving(true);
    try {
      const url    = modal === "add"
        ? `${API}/rooms`
        : `${API}/rooms/${selected.id}`;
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
      fetchRooms();
    } catch (e) {
      alert("Error: " + e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    try {
      const res = await fetch(`${API}/rooms/${selected.id}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) throw new Error(`HTTP ${res.status}`);
      setModal(null);
      fetchRooms();
    } catch (e) {
      alert("Error: " + e.message);
    } finally {
      setSaving(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const vacant     = rooms.filter((r) => !r.is_occupied).length;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Rooms</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {total} total · {vacant} vacant
          </p>
        </div>
        <button
          onClick={() => setModal("add")}
          className="px-3 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors self-start"
        >
          + Add Room
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <input
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search by room number…"
          className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <select
          value={block}
          onChange={(e) => { setBlock(e.target.value); setPage(1); }}
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All blocks</option>
          {["A", "B", "C", "D"].map((b) => (
            <option key={b} value={b}>
              Block {b}
            </option>
          ))}
        </select>
        <select
          value={isOccupied}
          onChange={(e) => { setIsOccupied(e.target.value); setPage(1); }}
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All</option>
          <option value="true">Occupied</option>
          <option value="false">Vacant</option>
        </select>
      </div>

      {error && (
        <div className="bg-red-900/40 border border-red-700 text-red-300 rounded-lg p-3 text-sm mb-4">
          {error}
        </div>
      )}

      {/* Grid */}
      {loading ? (
        <div className="text-center py-16 text-slate-500">Loading…</div>
      ) : rooms.length === 0 ? (
        <div className="text-center py-16 text-slate-500">
          No rooms found.{" "}
          <button
            className="underline text-indigo-400"
            onClick={() => setModal("add")}
          >
            Add one
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {rooms.map((r) => (
            <RoomCard
              key={r.id}
              room={r}
              onEdit={(room) => { setSelected(room); setModal("edit"); }}
              onDelete={(room) => { setSelected(room); setModal("delete"); }}
            />
          ))}
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between mt-6">
        <p className="text-xs text-slate-500">
          Page {page} of {totalPages}
        </p>
        <div className="flex gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40 hover:bg-slate-700 border border-slate-700 transition-colors"
          >
            ← Prev
          </button>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40 hover:bg-slate-700 border border-slate-700 transition-colors"
          >
            Next →
          </button>
        </div>
      </div>

      {/* Modals */}
      {modal === "add" && (
        <Modal title="Add Room" onClose={() => setModal(null)}>
          <RoomForm
            onSave={handleSave}
            onCancel={() => setModal(null)}
            loading={saving}
          />
        </Modal>
      )}
      {modal === "edit" && selected && (
        <Modal title="Edit Room" onClose={() => setModal(null)}>
          <RoomForm
            initial={selected}
            onSave={handleSave}
            onCancel={() => setModal(null)}
            loading={saving}
          />
        </Modal>
      )}
      {modal === "delete" && selected && (
        <Modal title="Delete Room" onClose={() => setModal(null)}>
          <p className="text-slate-300 text-sm mb-4">
            Remove room{" "}
            <span className="font-semibold text-white">{selected.room_number}</span>
            ? This cannot be undone.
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
