/**
 * server/index.js
 *
 * Entry point for the Smart Hostel Express + Socket.io server.
 *
 * Start with:  node index.js   or   npx nodemon index.js
 *
 * This server does two things:
 *   1. REST API  — Receives gate scan webhooks from Python, serves
 *                  attendance data to the React dashboard.
 *   2. WebSocket — Broadcasts real-time gate events to all connected
 *                  dashboard clients via Socket.io.
 */

require("dotenv").config(); // Load .env before anything else

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const attendanceRoutes = require("./routes/attendance");
const accountsRoutes = require("./routes/accounts");
const studentsRoutes = require("./routes/students");
const roomsRoutes = require("./routes/rooms");


// ─────────────────────────────────────────────────────────────
// SERVER SETUP
// ─────────────────────────────────────────────────────────────
const app = express();
const httpServer = http.createServer(app); // Socket.io wraps the HTTP server


// ─────────────────────────────────────────────────────────────
// SOCKET.IO
//
// FRONTEND_URL must match exactly where your React app is served.
//   Local dev:    http://localhost:3000
//   Production:   https://your-hostel-app.vercel.app
//
// Set FRONTEND_URL in your .env file.
// ─────────────────────────────────────────────────────────────
const io = new Server(httpServer, {
  cors: {
    // Allow both local dev and production Vercel URL
    origin: (process.env.FRONTEND_URL || "http://localhost:3000")
      .split(",")
      .map((url) => url.trim()),
    methods: ["GET", "POST"],
    credentials: true,
  },
  // Reconnection transport preference: WebSocket first, long-polling fallback
  transports: ["websocket", "polling"],
  // Ping/pong to detect dropped connections early
  pingTimeout: 10000,
  pingInterval: 25000,
});

// Attach io to the app object so routes can access it via req.app.get('io')
app.set("io", io);


// ─────────────────────────────────────────────────────────────
// EXPRESS MIDDLEWARE
// ─────────────────────────────────────────────────────────────

// Security headers (removes X-Powered-By, adds CSP, etc.)
app.use(helmet());

// HTTP request logging (dev format for local, combined for production)
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

// CORS — must match the Socket.io CORS config above
app.use(
  cors({
    origin: (process.env.FRONTEND_URL || "http://localhost:3000")
      .split(",")
      .map((url) => url.trim()),
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Webhook-Secret"],
    credentials: true,
  })
);

// Parse JSON request bodies (Python webhook sends JSON)
app.use(express.json({ limit: "1mb" }));

// Parse URL-encoded form data
app.use(express.urlencoded({ extended: true }));


// ─────────────────────────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────────────────────────
app.use("/api/attendance", attendanceRoutes);
app.use("/api/accounts", accountsRoutes);
app.use("/api/students", studentsRoutes);
app.use("/api/rooms", roomsRoutes);

// Health check — useful for Railway/Render uptime monitoring
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "hostel-gate-server",
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    connectedClients: io.engine.clientsCount,
  });
});

// 404 handler — catches any unmatched routes
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
});

// Global error handler
app.use((err, req, res, _next) => {
  console.error("[Express] Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});


// ─────────────────────────────────────────────────────────────
// SOCKET.IO CONNECTION HANDLER
// ─────────────────────────────────────────────────────────────
io.on("connection", (socket) => {
  const clientInfo = `${socket.id} (IP: ${socket.handshake.address})`;
  console.log(`[Socket.io] ✅ Client connected: ${clientInfo}`);
  console.log(`[Socket.io] Total connected: ${io.engine.clientsCount}`);

  // Send current occupancy to the newly connected client immediately
  // so their dashboard shows live numbers right away
  (async () => {
    try {
      const supabase = require("./lib/supabaseClient");
      if (!supabase) {
        const demoStore = require("./lib/demoStore");
        socket.emit("occupancy-update", demoStore.occupancy());
        return;
      }
      const { data } = await supabase.rpc("get_current_occupancy");
      const result = Array.isArray(data) ? data[0] : data;
      socket.emit("occupancy-update", {
        inside: result?.inside ?? 0,
        outside: result?.outside ?? 0,
      });
    } catch (e) {
      console.error("[Socket.io] Failed to send initial occupancy:", e.message);
    }
  })();

  socket.on("disconnect", (reason) => {
    console.log(`[Socket.io] ❌ Client disconnected: ${clientInfo} | Reason: ${reason}`);
  });

  socket.on("error", (err) => {
    console.error(`[Socket.io] Socket error for ${socket.id}:`, err);
  });
});


// ─────────────────────────────────────────────────────────────
// START SERVER
// ─────────────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT) || 5000;

httpServer.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════════════════╗
║      Smart Hostel Gate Server — Running              ║
╠══════════════════════════════════════════════════════╣
║  HTTP  : http://localhost:${PORT}                       ║
║  Health: http://localhost:${PORT}/health                ║
║  Gate  : POST http://localhost:${PORT}/api/attendance/gate-scan
╚══════════════════════════════════════════════════════╝
  `);
});

// Graceful shutdown on SIGTERM (sent by Railway, Render, Docker, etc.)
process.on("SIGTERM", () => {
  console.log("[Server] SIGTERM received. Closing HTTP server…");
  httpServer.close(() => {
    console.log("[Server] HTTP server closed.");
    process.exit(0);
  });
});

module.exports = { app, io }; // Exported for testing
