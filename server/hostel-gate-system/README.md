# Smart Hostel Gate System

AI-powered hostel gate management using face recognition, a real-time Node.js backend, and a live React dashboard.

```
IP Camera (RTSP)
     │
     ▼
gate_watcher.py  ── HTTP POST ──▶  Express Server (Node.js)
(Python, local)    /api/attendance/     │
                   gate-scan            ├── Supabase (PostgreSQL)
                                        │   INSERT attendance_log
                                        └── Socket.io → React Dashboard
                                                        (Vercel, browser)
```

---

## ✅ What's Already Done

| Component | Status |
|-----------|--------|
| **Supabase project** | ✅ Created — `hostel-gate-system` |
| **Database schema** | ✅ Applied — tables, indexes, RLS, triggers, stored proc |
| **Seed rooms** | ✅ A-101, A-102, A-201, B-101, B-102 |
| **Anon key** | ✅ Pre-filled in `frontend/.env.local.example` |
| **Webhook secret** | ✅ Pre-generated and synced across server + Python |
| **npm dependencies** | ✅ Installed in `server/node_modules/` |

**One missing value you must fill in:**
```
SUPABASE_SERVICE_ROLE_KEY
```
Get it from: **Supabase Dashboard → Project Settings → API → service_role**

---

## Project Details

| Key | Value |
|-----|-------|
| Supabase Project | `hostel-gate-system` |
| Supabase URL | `https://qqdpragqunwlghukiahd.supabase.co` |
| Supabase Anon Key | See `frontend/.env.local.example` |
| Webhook Secret | `d356bdb340e1e3e6b867e510c1758af25270490134a8aba4dfad2fc39eb2dd6c` |
| Region | `ap-south-1` (Mumbai — closest to Pakistan) |

---

## File Structure

```
hostel-gate-system/
├── .gitignore
├── railway.json               ← One-click Railway deploy config
├── schema.sql                 ← Already applied to Supabase
├── README.md
├── python/
│   ├── gate_watcher.py        ← Run on the local camera network
│   ├── encode_faces.py        ← One-time face encoding setup
│   └── requirements.txt
├── server/
│   ├── index.js               ← Express + Socket.io entry point
│   ├── routes/
│   │   └── attendance.js      ← Webhook & REST API routes
│   ├── lib/
│   │   └── supabaseClient.js  ← Supabase service role client
│   ├── package.json
│   └── .env.example           ← ⚠️ Copy to .env — add service role key
└── frontend/
    ├── components/
    │   └── GateDashboard.jsx  ← Drop into any Next.js project
    └── .env.local.example     ← Pre-filled — copy to .env.local
```

---

## Step 1 — Get the Service Role Key (1 minute)

1. Go to [supabase.com](https://supabase.com) → your **hostel-gate-system** project
2. **Settings → API → service_role** — copy the key
3. Open `server/.env.example`, paste it as `SUPABASE_SERVICE_ROLE_KEY`
4. Save the file as `server/.env`

---

## Step 2 — Run the Express Server (locally)

```bash
cd server/
cp .env.example .env
# ↑ paste your service role key in .env

npm run dev        # auto-restarts on changes
# or
npm start          # production mode
```

Test the server:
```bash
curl http://localhost:5000/health
```
Expected: `{ "status": "ok", "service": "hostel-gate-server", ... }`

---

## Step 3 — Deploy the Server to Railway

1. Push this repo to GitHub
2. Go to [railway.app](https://railway.app) → **New Project → Deploy from GitHub**
3. Select this repo — Railway auto-detects `railway.json`
4. Add environment variables in Railway dashboard:
   - `SUPABASE_URL` = `https://qqdpragqunwlghukiahd.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` = your service role key
   - `WEBHOOK_SECRET` = `d356bdb340e1e3e6b867e510c1758af25270490134a8aba4dfad2fc39eb2dd6c`
   - `FRONTEND_URL` = `https://your-hostel-app.vercel.app`
   - `PORT` = `5000`
5. Copy the Railway deployment URL (e.g. `https://hostel-gate.railway.app`)

---

## Step 4 — Set Up the React Dashboard

In your Next.js project:

```bash
npm install socket.io-client
```

Copy `frontend/components/GateDashboard.jsx` into your project.

Create `frontend/.env.local` (copy from `frontend/.env.local.example`):
```
NEXT_PUBLIC_SOCKET_URL=https://your-hostel-server.railway.app
NEXT_PUBLIC_SUPABASE_URL=https://qqdpragqunwlghukiahd.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<already filled in .env.local.example>
```

Use in a Next.js page:
```jsx
// app/dashboard/gate/page.jsx  (App Router)
import GateDashboard from '@/components/GateDashboard';
export default function GatePage() {
  return <GateDashboard />;
}
```

Deploy to Vercel → add the 3 `NEXT_PUBLIC_` env vars in Project Settings.

---

## Step 5 — Python Gate Watcher Setup

**Prerequisites:**
```bash
# Ubuntu / WSL:
sudo apt install build-essential cmake

# macOS:
brew install cmake
```

**Install Python dependencies:**
```bash
cd python/
pip install -r requirements.txt
```

**Encode student faces (one-time):**
1. Insert students into Supabase first (note their UUIDs from `users` table)
2. Create `python/student_photos/<student-uuid>/` per student
3. Add 3–5 front-facing photos per student (JPG/PNG)
4. Optionally create `student_metadata.json`:
   ```json
   { "<uuid>": { "name": "Ahmed Khan", "enrollment": "CS2021001" } }
   ```
5. Run:
   ```bash
   python encode_faces.py
   ```
   This generates `known_faces.json`

**Configure `gate_watcher.py`:**
- Set `CAMERA_RTSP_URL` to your IP camera's RTSP address
  - Hikvision: `rtsp://admin:pass@192.168.1.100:554/Streaming/Channels/101`
  - Laptop webcam (testing): `0`
- Set `WEBHOOK_URL` to your Railway server URL
- `WEBHOOK_SECRET` is already set to the pre-generated value

**Run:**
```bash
python gate_watcher.py
```

---

## Testing Without a Camera

Simulate a gate scan by sending a manual webhook:

```bash
# First, insert a test student in Supabase:
# Dashboard → Table Editor → users → Insert row
# Note the UUID generated, then:

curl -X POST http://localhost:5000/api/attendance/gate-scan \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: d356bdb340e1e3e6b867e510c1758af25270490134a8aba4dfad2fc39eb2dd6c" \
  -d '{
    "studentId": "PASTE-UUID-FROM-USERS-TABLE",
    "confidenceScore": 0.92,
    "cameraId": "main-gate"
  }'
```

Expected response:
```json
{ "success": true, "status": "Inside", "studentName": "...", "logId": "..." }
```

The React dashboard updates live within ~100ms.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `SUPABASE_SERVICE_ROLE_KEY` error | Key not in `.env` | Paste from Supabase Dashboard → Settings → API |
| Webhook returns 401 | Secret mismatch | Ensure `WEBHOOK_SECRET` matches in `server/.env` and `gate_watcher.py` |
| `PGRST116` error | Student UUID not found | Insert the student into `users` table first |
| Socket.io fails in production | CORS mismatch | Add your Vercel URL to `FRONTEND_URL` in Railway env vars |
| No face found in `encode_faces.py` | Poor photo | Use well-lit, front-facing, single-subject photos |
| Camera won't connect | Wrong RTSP URL | Test in VLC: Media → Open Network Stream |
