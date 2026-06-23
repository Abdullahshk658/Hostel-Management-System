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

-- ============================================================
-- TABLE: audit_logs
-- Minimal operational/audit trail.
-- Used by backend routes to record important actions.
-- ============================================================
CREATE TABLE IF NOT EXISTS audit_logs (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  action           VARCHAR(80),
  entity_type     VARCHAR(80),
  entity_id       UUID,
  actor_user_id   UUID,
  ip_address      VARCHAR(45),
  metadata        JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ============================================================
-- TABLE: notifications (optional stub)
-- Phase D: notification hooks can write here if desired.
-- ============================================================
CREATE TABLE IF NOT EXISTS notifications (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  type             VARCHAR(80),
  actor_user_id   UUID,
  entity_type     VARCHAR(80),
  entity_id       UUID,
  ip_address      VARCHAR(45),
  metadata        JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);


-- ============================================================
-- ACCOUNTS MANAGEMENT MODULE
-- A room allocation should create/update a billing_contract.
-- Invoices, payments, expenses, and refunds then write to the
-- accounting ledger without depending directly on room logic.
-- ============================================================

CREATE TABLE IF NOT EXISTS billing_contracts (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id              UUID         REFERENCES rooms(id) ON DELETE SET NULL,
  billing_cycle        VARCHAR(20)  NOT NULL DEFAULT 'monthly'
                                      CHECK (billing_cycle IN ('monthly', 'semester', 'custom')),
  cycle_anchor_day     INTEGER      NOT NULL DEFAULT 1 CHECK (cycle_anchor_day BETWEEN 1 AND 28),
  base_rent_amount     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (base_rent_amount >= 0),
  security_deposit     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  mess_plan_amount     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (mess_plan_amount >= 0),
  utilities_amount     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (utilities_amount >= 0),
  internet_amount      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (internet_amount >= 0),
  late_fee_amount      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (late_fee_amount >= 0),
  grace_period_days    INTEGER      NOT NULL DEFAULT 5 CHECK (grace_period_days >= 0),
  starts_on            DATE         NOT NULL DEFAULT CURRENT_DATE,
  ends_on              DATE,
  is_active            BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_invoices (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number       VARCHAR(50)  NOT NULL UNIQUE,
  user_id              UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id              UUID         REFERENCES rooms(id) ON DELETE SET NULL,
  billing_contract_id  UUID         REFERENCES billing_contracts(id) ON DELETE SET NULL,
  billing_cycle        VARCHAR(50)  NOT NULL,
  issue_date           DATE         NOT NULL DEFAULT CURRENT_DATE,
  due_date             DATE         NOT NULL,
  total_amount         NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount          NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  status               VARCHAR(20)  NOT NULL DEFAULT 'Open'
                                      CHECK (status IN ('Open', 'Partial', 'Paid', 'Overdue', 'Cancelled')),
  gateway_reference    VARCHAR(120),
  receipt_url          TEXT,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_invoice_line_items (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id           UUID         NOT NULL REFERENCES account_invoices(id) ON DELETE CASCADE,
  category             VARCHAR(40)  NOT NULL
                                      CHECK (category IN ('base_rent', 'security_deposit', 'utilities', 'internet', 'mess', 'laundry', 'fine', 'adjustment')),
  description          TEXT         NOT NULL,
  quantity             NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount               NUMERIC(12,2) NOT NULL DEFAULT 0,
  is_refundable        BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_payments (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id           UUID         NOT NULL REFERENCES account_invoices(id) ON DELETE CASCADE,
  user_id              UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount               NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_mode         VARCHAR(30)  NOT NULL
                                      CHECK (payment_mode IN ('cash', 'bank_transfer', 'card', 'mobile_wallet', 'gateway')),
  status               VARCHAR(20)  NOT NULL DEFAULT 'Received'
                                      CHECK (status IN ('Pending', 'Received', 'Failed', 'Reversed')),
  transaction_reference VARCHAR(120),
  received_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  reconciled_at        TIMESTAMPTZ,
  receipt_url          TEXT,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_ledger_entries (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  flow                 VARCHAR(10)  NOT NULL CHECK (flow IN ('inflow', 'outflow')),
  category             VARCHAR(80)  NOT NULL,
  transaction_type     VARCHAR(80)  NOT NULL,
  accounting_impact    VARCHAR(80)  NOT NULL,
  amount               NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  user_id              UUID         REFERENCES users(id) ON DELETE SET NULL,
  invoice_id           UUID         REFERENCES account_invoices(id) ON DELETE SET NULL,
  payment_id           UUID         REFERENCES account_payments(id) ON DELETE SET NULL,
  expense_id           UUID,
  metadata             JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_expenses (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number     VARCHAR(50)  UNIQUE,
  vendor_name          VARCHAR(255) NOT NULL,
  category             VARCHAR(60)  NOT NULL
                                      CHECK (category IN ('groceries', 'lpg', 'laundry', 'utilities', 'maintenance', 'payroll', 'asset_service', 'other')),
  amount               NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  expense_date         DATE         NOT NULL DEFAULT CURRENT_DATE,
  status               VARCHAR(30)  NOT NULL DEFAULT 'Pending approval'
                                      CHECK (status IN ('Pending approval', 'Scheduled', 'Paid', 'Rejected')),
  payment_mode         VARCHAR(30),
  vendor_invoice_url   TEXT,
  asset_id             VARCHAR(80),
  maintenance_type     VARCHAR(120),
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

ALTER TABLE account_ledger_entries
  DROP CONSTRAINT IF EXISTS account_ledger_entries_expense_id_fkey;

ALTER TABLE account_ledger_entries
  ADD CONSTRAINT account_ledger_entries_expense_id_fkey
  FOREIGN KEY (expense_id) REFERENCES account_expenses(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS security_deposit_refunds (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  deposit_amount       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  deductions_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deductions_amount >= 0),
  payable_amount       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (payable_amount >= 0),
  clearance_date       DATE,
  status               VARCHAR(30)  NOT NULL DEFAULT 'Clearance pending'
                                      CHECK (status IN ('Clearance pending', 'Ready to release', 'Paid', 'Rejected')),
  notes                TEXT,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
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

-- Accounts query patterns
CREATE INDEX IF NOT EXISTS idx_billing_contracts_user_active
  ON billing_contracts(user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_account_invoices_user_due
  ON account_invoices(user_id, due_date DESC);

CREATE INDEX IF NOT EXISTS idx_account_invoices_status_due
  ON account_invoices(status, due_date);

CREATE INDEX IF NOT EXISTS idx_account_payments_invoice
  ON account_payments(invoice_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_account_ledger_flow_category
  ON account_ledger_entries(flow, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_account_expenses_category_date
  ON account_expenses(category, expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_security_deposit_refunds_user_status
  ON security_deposit_refunds(user_id, status);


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

CREATE OR REPLACE TRIGGER trg_billing_contracts_updated_at
  BEFORE UPDATE ON billing_contracts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE TRIGGER trg_account_invoices_updated_at
  BEFORE UPDATE ON account_invoices
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE TRIGGER trg_account_expenses_updated_at
  BEFORE UPDATE ON account_expenses
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE TRIGGER trg_security_deposit_refunds_updated_at
  BEFORE UPDATE ON security_deposit_refunds
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE FUNCTION refresh_invoice_status()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.paid_amount >= NEW.total_amount THEN
    NEW.status = 'Paid';
  ELSIF NEW.paid_amount > 0 THEN
    NEW.status = 'Partial';
  ELSIF NEW.due_date < CURRENT_DATE AND NEW.status <> 'Cancelled' THEN
    NEW.status = 'Overdue';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_account_invoices_status
  BEFORE INSERT OR UPDATE OF total_amount, paid_amount, due_date, status ON account_invoices
  FOR EACH ROW EXECUTE FUNCTION refresh_invoice_status();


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
ALTER TABLE billing_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_invoice_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_deposit_refunds ENABLE ROW LEVEL SECURITY;

-- Service role: full unrestricted access (used by your Express backend)
CREATE POLICY "service_role_all_users" ON users
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_rooms" ON rooms
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_attendance" ON attendance_logs
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_billing_contracts" ON billing_contracts
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_account_invoices" ON account_invoices
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_account_invoice_line_items" ON account_invoice_line_items
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_account_payments" ON account_payments
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_account_ledger_entries" ON account_ledger_entries
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_account_expenses" ON account_expenses
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_all_security_deposit_refunds" ON security_deposit_refunds
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Authenticated users (logged-in warden/admin in the React frontend):
-- Read-only access to all tables
CREATE POLICY "authenticated_read_users" ON users
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_rooms" ON rooms
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_attendance" ON attendance_logs
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_billing_contracts" ON billing_contracts
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_account_invoices" ON account_invoices
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_account_invoice_line_items" ON account_invoice_line_items
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_account_payments" ON account_payments
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_account_ledger_entries" ON account_ledger_entries
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_account_expenses" ON account_expenses
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "authenticated_read_security_deposit_refunds" ON security_deposit_refunds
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
