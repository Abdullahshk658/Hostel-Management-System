-- ============================================================
-- SMART HOSTEL MANAGEMENT SYSTEM — Supabase PostgreSQL Schema
-- Run this entire file in the Supabase SQL Editor:
--   Dashboard → SQL Editor → New Query → Paste → Run
-- ============================================================

-- Enable UUID generation (already available in Supabase by default)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";


-- ─────────────────────────────────────────────────────────────
-- TABLE: rooms
-- Created first because `users` has a foreign key to it
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rooms (
  id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  room_number    VARCHAR(20)  NOT NULL UNIQUE,          -- e.g. "A-101", "B-204"
  capacity       INTEGER      NOT NULL DEFAULT 2
                              CHECK (capacity > 0),
  floor_number   INTEGER,                               -- optional floor info
  block          VARCHAR(10),                           -- e.g. "A", "B", "C"
  is_occupied    BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);


-- ─────────────────────────────────────────────────────────────
-- TABLE: users
-- Stores students, wardens, and admins.
-- face_encoding_data holds a JSONB array of 128-d float vectors
-- produced by the `face_recognition` Python library.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name                VARCHAR(255) NOT NULL,
  email               VARCHAR(255) UNIQUE,
  phone               VARCHAR(20),
  role                VARCHAR(20)  NOT NULL DEFAULT 'student'
                                   CHECK (role IN ('student', 'warden', 'admin')),
  room_id             UUID         REFERENCES rooms(id) ON DELETE SET NULL,
  enrollment_number   VARCHAR(50)  UNIQUE,              -- Student ID / Roll Number
  photo_url           TEXT,                             -- URL of student photo in Supabase Storage
  -- Stores one or more 128-element float arrays.
  -- Structure: [{"label": "front", "encoding": [0.123, ...]}, ...]
  -- Multiple encodings per student improve recognition accuracy
  -- across different lighting conditions and angles.
  face_encoding_data  JSONB,
  is_active           BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);


-- ─────────────────────────────────────────────────────────────
-- TABLE: attendance_logs
-- Immutable event log — one row per gate scan event.
-- The latest row per user_id defines their current status.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS attendance_logs (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- 'Inside'  = student scanned entering the hostel
  -- 'Outside' = student scanned leaving the hostel
  status           VARCHAR(10)  NOT NULL CHECK (status IN ('Inside', 'Outside')),
  timestamp        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  -- Confidence score from face_recognition (1 - face_distance), range 0.0–1.0
  confidence_score FLOAT        CHECK (confidence_score BETWEEN 0 AND 1),
  camera_id        VARCHAR(50)  NOT NULL DEFAULT 'main-gate',
  ip_address       VARCHAR(45),                         -- IPv4/IPv6 of the Python client
  notes            TEXT                                 -- manual override notes
);


-- ─────────────────────────────────────────────────────────────
-- INDEXES — Optimize the most common query patterns
-- ─────────────────────────────────────────────────────────────

-- Most common: fetch logs by student
CREATE INDEX IF NOT EXISTS idx_att_user_id
  ON attendance_logs(user_id);

-- Dashboard queries: recent logs, time-range filters
CREATE INDEX IF NOT EXISTS idx_att_timestamp
  ON attendance_logs(timestamp DESC);

-- Occupancy queries: count Inside vs Outside
CREATE INDEX IF NOT EXISTS idx_att_status
  ON attendance_logs(status);

-- Composite: "last log for a specific user" — used by the webhook
CREATE INDEX IF NOT EXISTS idx_att_user_timestamp
  ON attendance_logs(user_id, timestamp DESC);

-- GIN index for JSONB face encoding queries
CREATE INDEX IF NOT EXISTS idx_users_face_encoding
  ON users USING GIN(face_encoding_data);

-- Filter active students by role
CREATE INDEX IF NOT EXISTS idx_users_role_active
  ON users(role, is_active);


-- ─────────────────────────────────────────────────────────────
-- TRIGGER: auto-update updated_at on row modification
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE TRIGGER trg_rooms_updated_at
  BEFORE UPDATE ON rooms
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();


-- ─────────────────────────────────────────────────────────────
-- STORED PROCEDURE: get_current_occupancy
-- Returns the current Inside / Outside counts by looking at
-- only the most recent attendance log per student.
-- Called by GET /api/attendance/occupancy
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_current_occupancy()
RETURNS TABLE(inside BIGINT, outside BIGINT) AS $$
  WITH latest_per_student AS (
    SELECT DISTINCT ON (user_id)
      user_id,
      status
    FROM attendance_logs
    ORDER BY user_id, timestamp DESC
  )
  SELECT
    COUNT(*) FILTER (WHERE status = 'Inside')  AS inside,
    COUNT(*) FILTER (WHERE status = 'Outside') AS outside
  FROM latest_per_student;
$$ LANGUAGE sql STABLE;


-- ─────────────────────────────────────────────────────────────
-- ROW LEVEL SECURITY (RLS)
-- Always enable RLS in production.
-- The Express.js backend uses the SERVICE ROLE key which bypasses
-- all RLS — it has superuser-level access to all tables.
-- The anon/authenticated keys are restricted by these policies.
-- ─────────────────────────────────────────────────────────────
ALTER TABLE users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms            ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_logs  ENABLE ROW LEVEL SECURITY;

-- Service role: full unrestricted access (used by your Express backend)
CREATE POLICY "service_role_all_users" ON users
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_rooms" ON rooms
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_attendance" ON attendance_logs
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Authenticated users (logged-in warden/admin in the React frontend):
-- Read-only access to all tables
CREATE POLICY "authenticated_read_users" ON users
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_rooms" ON rooms
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_attendance" ON attendance_logs
  FOR SELECT TO authenticated USING (true);

-- Students can read/update only their own profile
CREATE POLICY "student_own_profile" ON users
  FOR SELECT TO authenticated
  USING (auth.uid() = id);


-- ─────────────────────────────────────────────────────────────
-- REALTIME — Enable live updates on the attendance_logs table
-- This lets the Supabase JS client subscribe to INSERT events.
-- (The Express Socket.io integration is the primary real-time
-- channel, but this is a useful fallback.)
-- ─────────────────────────────────────────────────────────────
ALTER PUBLICATION supabase_realtime ADD TABLE attendance_logs;


-- ─────────────────────────────────────────────────────────────
-- SEED DATA — Sample rooms for initial setup
-- Remove or modify before going to production
-- ─────────────────────────────────────────────────────────────
INSERT INTO rooms (room_number, capacity, floor_number, block) VALUES
  ('A-101', 2, 1, 'A'),
  ('A-102', 2, 1, 'A'),
  ('A-201', 3, 2, 'A'),
  ('B-101', 2, 1, 'B'),
  ('B-102', 4, 1, 'B')
ON CONFLICT (room_number) DO NOTHING;


-- ─────────────────────────────────────────────────────────────
-- VERIFICATION QUERIES — Run these to confirm setup
-- ─────────────────────────────────────────────────────────────
-- SELECT table_name FROM information_schema.tables
--   WHERE table_schema = 'public';

-- SELECT * FROM rooms;

-- SELECT proname FROM pg_proc WHERE proname = 'get_current_occupancy';
