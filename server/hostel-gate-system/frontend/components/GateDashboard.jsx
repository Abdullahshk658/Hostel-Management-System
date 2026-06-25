/**
 * frontend/components/GateDashboard.jsx
 *
 * Warden's Live Gate Dashboard
 * ─────────────────────────────
 * Connects to the Express + Socket.io server and shows a real-time
 * feed of student entries / exits at the main gate.
 *
 * Socket.io events consumed:
 *   "gate-scan"        — emitted by server/routes/attendance.js after every scan
 *   "occupancy-update" — emitted by server/index.js on initial connection
 *
 * REST endpoints consumed (initial hydration):
 *   GET /api/attendance/today      — today's full log
 *   GET /api/attendance/occupancy  — current inside/outside count
 *
 * Env vars (set in frontend/.env.local):
 *   NEXT_PUBLIC_SOCKET_URL  — http://localhost:5000  (or Railway URL)
 */

"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import { io } from "socket.io-client";

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5000";
const API_BASE   = SOCKET_URL;
const MAX_FEED_SIZE = 50;
const BADGE_GLOW_MS = 3000;

// ─── Utilities ────────────────────────────────────────────────────────────────

function getInitials(name = "") {
  return name.split(" ").slice(0, 2).map((n) => n[0]?.toUpperCase() ?? "").join("");
}

function formatTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-PK", {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
}

function formatRelative(iso) {
  if (!iso) return "—";
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 10)   return "just now";
  if (diff < 60)   return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return formatTime(iso);
}

const AVATAR_PALETTE = [
  "bg-violet-100 text-violet-700",
  "bg-sky-100    text-sky-700",
  "bg-emerald-100 text-emerald-700",
  "bg-amber-100  text-amber-700",
  "bg-rose-100   text-rose-700",
  "bg-teal-100   text-teal-700",
  "bg-orange-100 text-orange-700",
  "bg-indigo-100 text-indigo-700",
];

function avatarColor(name = "") {
  const sum = [...name].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return AVATAR_PALETTE[sum % AVATAR_PALETTE.length];
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Avatar({ name }) {
  return (
    <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarColor(name)}`}>
      {getInitials(name)}
    </div>
  );
}

function StatusBadge({ status, isNew }) {
  const base = "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-all duration-300";
  if (status === "Inside") {
    return (
      <span className={`${base} ${isNew ? "scale-110 bg-emerald-500 text-white shadow-md shadow-emerald-200" : "bg-emerald-50 text-emerald-700"}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${isNew ? "animate-ping bg-white" : "bg-emerald-500"}`} />
        Entered
      </span>
    );
  }
  return (
    <span className={`${base} ${isNew ? "scale-110 bg-slate-700 text-white shadow-md shadow-slate-300" : "bg-slate-100 text-slate-600"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${isNew ? "animate-ping bg-white" : "bg-slate-400"}`} />
      Exited
    </span>
  );
}

function StatCard({ icon, value, label, accent }) {
  return (
    <div className={`flex flex-col gap-1 rounded-2xl border p-4 ${accent}`}>
      <span className="text-xl">{icon}</span>
      <span className="text-3xl font-bold tabular-nums leading-none">{value ?? "—"}</span>
      <span className="text-xs font-medium uppercase tracking-wide opacity-70">{label}</span>
    </div>
  );
}

function ConnectionPill({ status }) {
  const styles = {
    connected:    "bg-emerald-50 text-emerald-700 border-emerald-200",
    disconnected: "bg-red-50    text-red-700    border-red-200",
    connecting:   "bg-amber-50  text-amber-700  border-amber-200",
  };
  const dots = {
    connected:    "bg-emerald-500 animate-pulse",
    disconnected: "bg-red-500",
    connecting:   "bg-amber-500 animate-pulse",
  };
  const labels = { connected: "Live", disconnected: "Offline", connecting: "Connecting…" };
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${styles[status]}`}>
      <span className={`h-2 w-2 rounded-full ${dots[status]}`} />
      {labels[status]}
    </span>
  );
}

function FeedRow({ log, isNew }) {
  return (
    <div className={`flex items-center gap-4 rounded-xl px-4 py-3 transition-all duration-500 ${isNew ? "bg-white shadow-md shadow-black/5 ring-1 ring-black/5" : "bg-transparent hover:bg-slate-50"}`}>
      <Avatar name={log.studentName} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-slate-800">{log.studentName}</p>
        {log.enrollmentNumber && <p className="text-xs text-slate-400">{log.enrollmentNumber}</p>}
      </div>
      {log.confidenceScore != null && (
        <span className="hidden text-xs tabular-nums text-slate-400 sm:block" title="Face recognition confidence">
          {Math.round(log.confidenceScore * 100)}%
        </span>
      )}
      <span className="hidden text-xs tabular-nums text-slate-400 md:block">{formatRelative(log.timestamp)}</span>
      <StatusBadge status={log.status} isNew={isNew} />
    </div>
  );
}

function EmptyFeed({ loading }) {
  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-slate-400">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-500" />
        <p className="text-sm">Loading today&apos;s activity…</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-slate-400">
      <svg className="h-12 w-12 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
      </svg>
      <p className="text-sm">No gate activity yet today</p>
      <p className="text-xs opacity-70">Events will appear here as students scan in</p>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function GateDashboard() {
  const [connStatus,      setConnStatus]      = useState("connecting");
  const [feed,            setFeed]            = useState([]);
  const [newLogIds,       setNewLogIds]       = useState(new Set());
  const [occupancy,       setOccupancy]       = useState({ inside: 0, outside: 0 });
  const [totalToday,      setTotalToday]      = useState(0);
  const [loadingHistory,  setLoadingHistory]  = useState(true);
  const [filter,          setFilter]          = useState("all");
  const [search,          setSearch]          = useState("");

  const socketRef  = useRef(null);
  const feedTopRef = useRef(null);

  // Socket.io connection
  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ["websocket", "polling"],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 10000,
    });
    socketRef.current = socket;

    socket.on("connect",       () => { console.log("[GateDashboard] ✅ Connected:", socket.id); setConnStatus("connected"); });
    socket.on("disconnect",    (r) => { console.warn("[GateDashboard] ⚠️ Disconnected:", r);   setConnStatus("disconnected"); });
    socket.on("connect_error", (e) => { console.error("[GateDashboard] Error:", e.message);     setConnStatus("disconnected"); });
    socket.on("reconnecting",  ()  => setConnStatus("connecting"));

    // Main real-time gate event  ← server emits "gate-scan" (hyphen, not underscore)
    socket.on("gate-scan", (event) => {
      console.log("[GateDashboard] gate-scan:", event);
      const entry = {
        logId: event.logId, studentId: event.studentId,
        studentName: event.studentName, enrollmentNumber: event.enrollmentNumber,
        status: event.status, confidenceScore: event.confidenceScore,
        cameraId: event.cameraId, timestamp: event.timestamp,
      };
      setFeed((prev) => [entry, ...prev].slice(0, MAX_FEED_SIZE));
      setTotalToday((n) => n + 1);
      setOccupancy((prev) =>
        event.status === "Inside"
          ? { inside: prev.inside + 1, outside: Math.max(0, prev.outside - 1) }
          : { inside: Math.max(0, prev.inside - 1), outside: prev.outside + 1 }
      );
      setNewLogIds((prev) => new Set([...prev, event.logId]));
      setTimeout(() => {
        setNewLogIds((prev) => { const n = new Set(prev); n.delete(event.logId); return n; });
      }, BADGE_GLOW_MS);
      feedTopRef.current?.scrollIntoView({ behavior: "smooth" });
    });

    // Sent once on initial connection  ← server emits "occupancy-update"
    socket.on("occupancy-update", (data) => {
      console.log("[GateDashboard] occupancy-update:", data);
      setOccupancy({ inside: data.inside ?? 0, outside: data.outside ?? 0 });
    });

    return () => socket.disconnect();
  }, []);

  // Fetch today's history on mount
  useEffect(() => {
    async function loadHistory() {
      try {
        setLoadingHistory(true);
        const res  = await fetch(`${API_BASE}/api/attendance/today?limit=50`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.success && Array.isArray(data.logs)) {
          setFeed(data.logs.map((log) => ({
            logId: log.logId, studentId: log.studentId, studentName: log.studentName,
            enrollmentNumber: log.enrollmentNumber, status: log.status,
            confidenceScore: log.confidenceScore, cameraId: log.cameraId, timestamp: log.timestamp,
          })).slice(0, MAX_FEED_SIZE));
          setTotalToday(data.total ?? data.logs.length);
        }
      } catch (err) {
        console.error("[GateDashboard] History fetch failed:", err);
      } finally {
        setLoadingHistory(false);
      }
    }
    loadHistory();
  }, []);

  // Fetch live occupancy on mount
  useEffect(() => {
    async function loadOccupancy() {
      try {
        const res  = await fetch(`${API_BASE}/api/attendance/occupancy`);
        if (!res.ok) return;
        const data = await res.json();
        setOccupancy({ inside: data.inside ?? 0, outside: data.outside ?? 0 });
      } catch (err) {
        console.error("[GateDashboard] Occupancy fetch failed:", err);
      }
    }
    loadOccupancy();
  }, []);

  const filteredFeed = feed.filter((log) => {
    const matchFilter =
      filter === "all" ||
      (filter === "inside"  && log.status === "Inside") ||
      (filter === "outside" && log.status === "Outside");
    const matchSearch =
      !search ||
      log.studentName?.toLowerCase().includes(search.toLowerCase()) ||
      log.enrollmentNumber?.toLowerCase().includes(search.toLowerCase());
    return matchFilter && matchSearch;
  });

  const handleReconnect = useCallback(() => {
    if (socketRef.current) { setConnStatus("connecting"); socketRef.current.connect(); }
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-3xl">

        {/* Header */}
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Gate Monitor</h1>
            <p className="mt-0.5 text-sm text-slate-500">Main entrance — live view</p>
          </div>
          <div className="flex items-center gap-2">
            <ConnectionPill status={connStatus} />
            {connStatus === "disconnected" && (
              <button onClick={handleReconnect}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 active:scale-95">
                Reconnect
              </button>
            )}
          </div>
        </div>

        {/* Stats */}
        <div className="mb-6 grid grid-cols-3 gap-3">
          <StatCard icon="🏠" value={occupancy.inside}  label="Inside now"   accent="border-emerald-100 bg-emerald-50 text-emerald-800" />
          <StatCard icon="🚪" value={occupancy.outside} label="Outside now"  accent="border-slate-200 bg-white text-slate-700" />
          <StatCard icon="📋" value={totalToday}        label="Scans today"  accent="border-violet-100 bg-violet-50 text-violet-800" />
        </div>

        {/* Filter + Search */}
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            {[{ key: "all", label: "All" }, { key: "inside", label: "Entered" }, { key: "outside", label: "Exited" }].map(({ key, label }) => (
              <button key={key} onClick={() => setFilter(key)}
                className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-all ${filter === key ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="relative flex-1">
            <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input type="text" placeholder="Search by name or ID…" value={search} onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm text-slate-800 placeholder-slate-400 shadow-sm outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-100" />
          </div>
        </div>

        {/* Live feed */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-700">Recent activity</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              {filteredFeed.length} event{filteredFeed.length !== 1 ? "s" : ""}
            </span>
          </div>
          <div ref={feedTopRef} />
          <div className="divide-y divide-slate-50 px-2 py-2">
            {filteredFeed.length === 0 ? (
              <EmptyFeed loading={loadingHistory} />
            ) : (
              filteredFeed.map((log) => <FeedRow key={log.logId} log={log} isNew={newLogIds.has(log.logId)} />)
            )}
          </div>
          {feed.length >= MAX_FEED_SIZE && (
            <div className="border-t border-slate-100 px-4 py-2.5 text-center text-xs text-slate-400">
              Showing the {MAX_FEED_SIZE} most recent events
            </div>
          )}
        </div>

        {/* Debug panel (dev only) */}
        {process.env.NODE_ENV === "development" && (
          <details className="mt-4 rounded-xl border border-dashed border-slate-200 p-4">
            <summary className="cursor-pointer font-mono text-xs text-slate-400">Debug info (dev only)</summary>
            <pre className="mt-2 overflow-x-auto text-xs text-slate-500">
              {JSON.stringify({ socketUrl: SOCKET_URL, connStatus, feedLength: feed.length, occupancy, totalToday }, null, 2)}
            </pre>
          </details>
        )}

      </div>
    </div>
  );
}
