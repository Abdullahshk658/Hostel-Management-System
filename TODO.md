# Hostel Gate System — Modernization TODO

## Phase A — Modern app shell + navigation + role-based UI (keep Gate Monitor working)
- [x] Inspect frontend setup (Tailwind/Next) and current global styles
- [x] Implement app shell (topbar + sidebar) and route-based navigation
- [x] Add role-aware UI gating (warden/admin/manager vs student)
- [x] Keep existing Gate Monitor route fully working (socket.io + filters)

## Phase B — Expanded attendance history API + page
- [x] Add backend endpoint(s):
  - GET /api/attendance (date range, status, search, pagination, CSV export)
- [x] Build Attendance page:
  - filters + pagination + CSV export
- [ ] Verify real-time feed still updates correctly

## Phase C — Students/Rooms CRUD APIs + pages
- [x] Add backend routes:
  - /api/students (CRUD + activate/deactivate + room assignment)
  - /api/rooms (CRUD + search + occupancy indicator)
- [x] Build Students page (table + forms)
- [x] Build Rooms page (table + forms + occupancy)
- [x] Verify CRUD works end-to-end with Supabase

## Phase D — Operational upgrades
- [ ] Add audit logging (minimal first pass; optionally add audit_logs table)
- [ ] Add export endpoints (attendance CSV; invoices CSV later)
- [ ] Add notification hooks (stubs that log actions)

## Phase E — UI polish
- [ ] Consistent component library (tables, modals, skeletons)
- [ ] Accessibility pass
- [ ] Responsive improvements

## Run commands
- Frontend: cd frontend && npm install && npm run dev
- Backend: cd server && npm install && node index.js
