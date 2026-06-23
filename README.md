# Smart Hostel Gate System

Real-time hostel gate monitoring with:

- Express + Socket.io backend for attendance events
- Supabase PostgreSQL database
- Next.js warden dashboard
- Python face-recognition gate watcher for the camera machine
- Accounts management for receivables, expenses, ledgers, arrears, and refunds

## Local Production Run

Backend:

```bash
cd server
cp .env.example .env
npm install
npm start
```

Frontend:

```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run build
npm start
```

Open:

- Dashboard: `http://localhost:3000`
- API health: `http://localhost:5000/health`

## Environment

`server/.env`:

```ini
SUPABASE_URL=https://qqdpragqunwlghukiahd.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-private-service-role-key
WEBHOOK_SECRET=your-shared-webhook-secret
FRONTEND_URL=http://localhost:3000
PORT=5000
NODE_ENV=production
```

`frontend/.env.local`:

```ini
NEXT_PUBLIC_SOCKET_URL=http://localhost:5000
NEXT_PUBLIC_SUPABASE_URL=https://qqdpragqunwlghukiahd.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-public-anon-key
```

`python/.env.example` documents camera and webhook settings for the gate watcher. The watcher reads these values from environment variables, so camera credentials do not need to be hard-coded.

## Cloud Deployment

Backend on Railway:

1. Deploy this repository from GitHub.
2. Railway will use `railway.json`.
3. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WEBHOOK_SECRET`, `FRONTEND_URL`, and `NODE_ENV=production`.
4. Confirm `/health` returns `{"status":"ok"}`.

Frontend on Vercel:

1. Import the `frontend` directory as the project root.
2. Add the three `NEXT_PUBLIC_*` variables.
3. Set `NEXT_PUBLIC_SOCKET_URL` to the Railway backend URL.
4. Add the Vercel domain to backend `FRONTEND_URL`.

## Camera Setup

```bash
cd python
pip install -r requirements.txt
python encode_faces.py
python gate_watcher.py
```

Before running `encode_faces.py`, create:

```text
python/student_photos/<student-uuid>/*.jpg
```

Each folder name must match a Supabase `users.id` UUID.

## Verification

These checks were used for the completed project:

```bash
cd frontend && npm run lint && npm run build
cd server && node --check index.js && node --check routes/attendance.js
```

Runtime endpoints:

- `GET /health`
- `GET /api/attendance/occupancy`
- `GET /api/attendance/today?limit=5`
- `POST /api/attendance/gate-scan`
- `POST /api/attendance/demo-scan` for local dashboard testing; disabled in production unless `ALLOW_DEMO_SCANS=true`
- `GET /api/accounts/summary`

If Supabase credentials are not configured, the backend stays online with local demo attendance data so the dashboard can still be tested. When Supabase is configured, the normal attendance endpoints use the live database and the dashboard's Demo scan button emits a non-production Socket.io test event without writing to Supabase.

## Accounts Module

Run the latest `schema.sql` in Supabase to create the accounts tables:

- `billing_contracts` keeps room allocation triggers decoupled from accounting.
- `account_invoices`, `account_invoice_line_items`, and `account_payments` cover recurring rent, deposits, utilities, mess, fines, partial payments, and reconciliation.
- `account_expenses` and `account_ledger_entries` track vendor payouts, utilities, maintenance, payroll, and accounting impact.
- `security_deposit_refunds` tracks checkout refunds with dues and damage deductions.

The frontend accounts tab falls back to demo preview data until those tables exist.
