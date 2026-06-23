/**
 * frontend/components/GateDashboard.jsx
 *
 * The Warden's Live Gate Dashboard
 * ==================================
 * Connects to the Express Socket.io server and displays an auto-updating
 * feed of student entries and exits as they happen at the main gate.
 *
 * Prerequisites:
 *   npm install socket.io-client
 *
 * Environment variables (Next.js — set in .env.local or Vercel dashboard):
 *   NEXT_PUBLIC_SOCKET_URL  — URL of your Express server
 *                             Local:      http://localhost:5000
 *                             Production: https://your-server.railway.app
 *
 * Usage in a Next.js page (pages/dashboard/gate.jsx):
 *   import GateDashboard from '@/components/GateDashboard';
 *   export default function GatePage() {
 *     return <GateDashboard />;
 *   }
 */

"use client"; // Required for Next.js App Router

import React, { useEffect, useState, useRef, useCallback } from "react";
import { io } from "socket.io-client";

// ─────────────────────────────────────────────────────────────
// CONFIGURATION
//
// In Vercel: Project Settings → Environment Variables
//   NEXT_PUBLIC_SOCKET_URL = https://your-express-server.railway.app
//
// In .env.local (local dev):
//   NEXT_PUBLIC_SOCKET_URL = http://localhost:5000
// ─────────────────────────────────────────────────────────────
const SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5000";

// Your Express API base URL (usually the same as SOCKET_URL)
const API_BASE_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5000";

// Maximum log entries shown in the feed (oldest are dropped beyond this)
const MAX_FEED_SIZE = 50;

// How long a status badge animates before settling (ms)
const BADGE_ANIMATION_MS = 3000;


// ─────────────────────────────────────────────────────────────
// UTILITY HELPERS
// ─────────────────────────────────────────────────────────────

/** Returns initials from a full name. "Jane Doe" → "JD" */
function getInitials(name = "") {
  return name
    .split(" ")
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() ?? "")
    .join("");
}

/** Formats an ISO timestamp as "HH:MM:SS" in local time */
function formatTime(isoString) {
  return new Date(isoString).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/** Formats an ISO timestamp as a relative human-friendly string */
function formatRelative(isoString) {
  const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diff < 10) return "just now";
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return formatTime(isoString);
}

/**
 * Deterministically picks one of 8 avatar background colours
 * based on the student's name (same name always gets same colour).
 */
const AVATAR_COLORS = [
  "bg-violet-100 text-violet-700",
  "bg-sky-100 text-sky-700",
  "bg-emerald-100 text-emerald-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-teal-100 text-teal-700",
  "bg-orange-100 text-orange-700",
  "bg-indigo-100 text-indigo-700",
];

function avatarColor(name = "") {
  const sum = [...name].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}


// ─────────────────────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────────────────────

/** Status badge rendered on each feed row */
function StatusBadge({ status, isNew }) {
  const base = "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-all duration-300";

  if (status === "Inside") {
    return (
      <span
        className={`${base} ${
          isNew
            ? "bg-emerald-500 text-white scale-110 shadow-md shadow-emerald-200"
            : "bg-emerald-50 text-emerald-700"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isNew ? "bg-white animate-ping" : "bg-emerald-500"
          }`}
        />
        Entered
      </span>
    );
  }

  return (
    <span
      className={`${base} ${
        isNew
          ? "bg-slate-700 text-white scale-110 shadow-md shadow-slate-300"
          : "bg-slate-100 text-slate-600"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isNew ? "bg-white animate-ping" : "bg-slate-400"
        }`}
      />
      Exited
    </span>
  );
}

/** Avatar circle with initials */
function Avatar({ name }) {
  return (
    <div
      className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarColor(name)}`}
    >
      {getInitials(name)}
    </div>
  );
}

/** Stat card for the summary row */
function StatCard({ icon, value, label, accent }) {
  return (
    <div
      className={`flex flex-col gap-1 rounded-2xl border p-4 ${accent}`}
    >
      <span className="text-xl">{icon}</span>
      <span className="text-3xl font-bold tabular-nums leading-none">
        {value}
      </span>
      <span className="text-xs font-medium uppercase tracking-wide opacity-70">
        {label}
      </span>
    </div>
  );
}

/** Connection status pill shown at the top-right */
function ConnectionPill({ status }) {
  const variants = {
    connected: "bg-emerald-50 text-emerald-700 border-emerald-200",
    disconnected: "bg-red-50 text-red-700 border-red-200",
    connecting: "bg-amber-50 text-amber-700 border-amber-200",
  };

  const dots = {
    connected: "bg-emerald-500 animate-pulse",
    disconnected: "bg-red-500",
    connecting: "bg-amber-500 animate-pulse",
  };

  const labels = {
    connected: "Live",
    disconnected: "Offline",
    connecting: "Connecting…",
  };

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${variants[status]}`}
    >
      <span className={`h-2 w-2 rounded-full ${dots[status]}`} />
      {labels[status]}
    </span>
  );
}

/** Single row in the gate feed */
function FeedRow({ log, isNew }) {
  return (
    <div
      className={`flex items-center gap-4 rounded-xl px-4 py-3 transition-all duration-500 ${
        isNew
          ? "bg-white shadow-md shadow-black/5 ring-1 ring-black/5"
          : "bg-transparent hover:bg-slate-50"
      }`}
    >
      {/* Avatar */}
      <Avatar name={log.studentName} />

      {/* Name + enrollment */}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-slate-800">
          {log.studentName}
        </p>
        {log.enrollmentNumber && (
          <p className="text-xs text-slate-400">{log.enrollmentNumber}</p>
        )}
      </div>

      {/* Confidence score (if available) */}
      {log.confidenceScore != null && (
        <span
          className="hidden text-xs tabular-nums text-slate-400 sm:block"
          title="Face recognition confidence"
        >
          {Math.round(log.confidenceScore * 100)}%
        </span>
      )}

      {/* Time */}
      <span className="hidden text-xs tabular-nums text-slate-400 md:block">
        {formatRelative(log.timestamp)}
      </span>

      {/* Status badge */}
      <StatusBadge status={log.status} isNew={isNew} />
    </div>
  );
}

/** Empty state shown before any scans arrive */
function EmptyFeed({ loading }) {
  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-slate-400">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-500" />
        <p className="text-sm">Loading today's activity…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 py-16 text-slate-400">
      <svg
        className="h-12 w-12 opacity-30"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
        />
      </svg>
      <p className="text-sm">No gate activity yet today</p>
      <p className="text-xs opacity-70">Events will appear here as students scan in</p>
    </div>
  );
}


// ─────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────

export default function GateDashboard() {
  // ── State ──────────────────────────────────────────────────
  const [connectionStatus, setConnectionStatus] = useState("connecting");
  const [feed, setFeed] = useState([]); // Array of gate scan log objects
  const [newLogIds, setNewLogIds] = useState(new Set()); // IDs currently animating
  const [occupancy, setOccupancy] = useState({ inside: 0, outside: 0 });
  const [totalToday, setTotalToday] = useState(0);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [filter, setFilter] = useState("all"); // 'all' | 'inside' | 'outside'
  const [searchQuery, setSearchQuery] = useState("");

  // ── Refs ───────────────────────────────────────────────────
  const socketRef = useRef(null); // Holds the Socket.io instance
  const feedTopRef = useRef(null); // Used to auto-scroll to newest events

  // ── Socket.io Connection ───────────────────────────────────
  useEffect(() => {
    /**
     * Initialize Socket.io connection.
     * We use autoConnect: true and rely on the library's built-in
     * reconnection logic (exponential back-off by default).
     */
    const socket = io(SOCKET_URL, {
      transports: ["websocket", "polling"],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 10000,
    });

    socketRef.current = socket;

    socket.on("connect", () => {
      console.log("[GateDashboard] ✅ Connected to Socket.io:", socket.id);
      setConnectionStatus("connected");
    });

    socket.on("disconnect", (reason) => {
      console.warn("[GateDashboard] ⚠️ Disconnected:", reason);
      setConnectionStatus("disconnected");
    });

    socket.on("connect_error", (err) => {
      console.error("[GateDashboard] Connection error:", err.message);
      setConnectionStatus("disconnected");
    });

    socket.on("reconnecting", () => {
      setConnectionStatus("connecting");
    });

    // ── Primary real-time event ────────────────────────────
    // Emitted by the Express server after every successful gate scan
    socket.on("gate-scan", (event) => {
      /**
       * event shape:
       *   {
       *     logId, studentId, studentName, enrollmentNumber,
       *     status, confidenceScore, cameraId, timestamp, previousStatus
       *   }
       */
      console.log("[GateDashboard] Gate scan event:", event);

      const newEntry = {
        logId: event.logId,
        studentId: event.studentId,
        studentName: event.studentName,
        enrollmentNumber: event.enrollmentNumber,
        status: event.status,
        confidenceScore: event.confidenceScore,
        cameraId: event.cameraId,
        timestamp: event.timestamp,
      };

      // Prepend to feed and cap at MAX_FEED_SIZE
      setFeed((prev) => [newEntry, ...prev].slice(0, MAX_FEED_SIZE));
      setTotalToday((n) => n + 1);

      // Update occupancy counters
      setOccupancy((prev) => {
        if (event.status === "Inside") {
          return { inside: prev.inside + 1, outside: Math.max(0, prev.outside - 1) };
        } else {
          return { inside: Math.max(0, prev.inside - 1), outside: prev.outside + 1 };
        }
      });

      // Mark this entry as "new" for BADGE_ANIMATION_MS, then clear it
      setNewLogIds((prev) => new Set([...prev, event.logId]));
      setTimeout(() => {
        setNewLogIds((prev) => {
          const next = new Set(prev);
          next.delete(event.logId);
          return next;
        });
      }, BADGE_ANIMATION_MS);

      // Smooth-scroll the feed to the top so the new entry is visible
      feedTopRef.current?.scrollIntoView({ behavior: "smooth" });
    });

    // ── Occupancy update sent on initial connection ────────
    socket.on("occupancy-update", (data) => {
      setOccupancy({ inside: data.inside ?? 0, outside: data.outside ?? 0 });
    });

    // ── Cleanup on unmount ─────────────────────────────────
    return () => {
      console.log("[GateDashboard] Disconnecting socket on unmount");
      socket.disconnect();
    };
  }, []); // Empty dep array — socket initialises once on mount

  // ── Fetch today's history on mount ────────────────────────
  useEffect(() => {
    async function fetchTodayHistory() {
      try {
        setIsLoadingHistory(true);
        const response = await fetch(`${API_BASE_URL}/api/attendance/today?limit=50`);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();

        if (data.success && Array.isArray(data.logs)) {
          // Normalise the response to match the socket event shape
          const normalised = data.logs.map((log) => ({
            logId: log.logId,
            studentId: log.studentId,
            studentName: log.studentName,
            enrollmentNumber: log.enrollmentNumber,
            status: log.status,
            confidenceScore: log.confidenceScore,
            cameraId: log.cameraId,
            timestamp: log.timestamp,
          }));

          setFeed(normalised.slice(0, MAX_FEED_SIZE));
          setTotalToday(data.total ?? normalised.length);
        }
      } catch (err) {
        console.error("[GateDashboard] Failed to fetch history:", err);
        // Non-fatal — the socket will still push live updates
      } finally {
        setIsLoadingHistory(false);
      }
    }

    fetchTodayHistory();
  }, []);

  // ── Fetch live occupancy on mount ──────────────────────────
  useEffect(() => {
    async function fetchOccupancy() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/attendance/occupancy`);
        if (!response.ok) return;
        const data = await response.json();
        setOccupancy({ inside: data.inside ?? 0, outside: data.outside ?? 0 });
      } catch (err) {
        console.error("[GateDashboard] Failed to fetch occupancy:", err);
      }
    }
    fetchOccupancy();
  }, []);

  // ── Filtered + searched feed ───────────────────────────────
  const filteredFeed = feed.filter((log) => {
    const matchesFilter =
      filter === "all" ||
      (filter === "inside" && log.status === "Inside") ||
      (filter === "outside" && log.status === "Outside");

    const matchesSearch =
      !searchQuery ||
      log.studentName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.enrollmentNumber?.toLowerCase().includes(searchQuery.toLowerCase());

    return matchesFilter && matchesSearch;
  });

  // ── Manual reconnect ──────────────────────────────────────
  const handleReconnect = useCallback(() => {
    if (socketRef.current) {
      setConnectionStatus("connecting");
      socketRef.current.connect();
    }
  }, []);


  // ─────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-3xl">

        {/* ── Header ─────────────────────────────────────────── */}
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Gate Monitor
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Main entrance — live view
            </p>
          </div>

          <div className="flex items-center gap-2">
            <ConnectionPill status={connectionStatus} />
            {connectionStatus === "disconnected" && (
              <button
                onClick={handleReconnect}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 active:scale-95"
              >
                Reconnect
              </button>
            )}
          </div>
        </div>

        {/* ── Stats row ──────────────────────────────────────── */}
        <div className="mb-6 grid grid-cols-3 gap-3">
          <StatCard
            icon="🏠"
            value={occupancy.inside}
            label="Inside now"
            accent="border-emerald-100 bg-emerald-50 text-emerald-800"
          />
          <StatCard
            icon="🚪"
            value={occupancy.outside}
            label="Outside now"
            accent="border-slate-200 bg-white text-slate-700"
          />
          <StatCard
            icon="📋"
            value={totalToday}
            label="Scans today"
            accent="border-violet-100 bg-violet-50 text-violet-800"
          />
        </div>

        {/* ── Filter + Search bar ────────────────────────────── */}
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* Filter tabs */}
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            {[
              { key: "all", label: "All" },
              { key: "inside", label: "Entered" },
              { key: "outside", label: "Exited" },
            ].map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setFilter(key)}
                className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-all ${
                  filter === key
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative flex-1">
            <svg
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="text"
              placeholder="Search by name or ID…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm text-slate-800 placeholder-slate-400 shadow-sm outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
            />
          </div>
        </div>

        {/* ── Live feed ──────────────────────────────────────── */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

          {/* Feed header */}
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-700">
              Recent activity
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              {filteredFeed.length} event{filteredFeed.length !== 1 ? "s" : ""}
            </span>
          </div>

          {/* Scroll anchor — new items prepend above this */}
          <div ref={feedTopRef} />

          {/* Feed body */}
          <div className="divide-y divide-slate-50 px-2 py-2">
            {filteredFeed.length === 0 ? (
              <EmptyFeed loading={isLoadingHistory} />
            ) : (
              filteredFeed.map((log) => (
                <FeedRow
                  key={log.logId}
                  log={log}
                  isNew={newLogIds.has(log.logId)}
                />
              ))
            )}
          </div>

          {/* Feed footer — shows when feed is truncated */}
          {feed.length >= MAX_FEED_SIZE && (
            <div className="border-t border-slate-100 px-4 py-2.5 text-center text-xs text-slate-400">
              Showing the {MAX_FEED_SIZE} most recent events
            </div>
          )}
        </div>

        {/* ── Debug info (visible in development only) ───────── */}
        {process.env.NODE_ENV === "development" && (
          <details className="mt-4 rounded-xl border border-dashed border-slate-200 p-4">
            <summary className="cursor-pointer text-xs font-mono text-slate-400">
              Debug info (dev only)
            </summary>
            <pre className="mt-2 overflow-x-auto text-xs text-slate-500">
              {JSON.stringify(
                {
                  socketUrl: SOCKET_URL,
                  connectionStatus,
                  feedLength: feed.length,
                  occupancy,
                  totalToday,
                },
                null,
                2
              )}
            </pre>
          </details>
        )}

      </div>
    </div>
  );
}
