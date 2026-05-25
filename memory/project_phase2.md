# Phase 2 — Task Assignment + Stage Deadline

> Selesai: 2026-05-25. Semua 8 sub-task DONE, di-deploy + committed ke main.

---

## Overview

Fitur manajemen tugas internal dan monitoring deadline per-stage order.
- **staff_tasks**: task yang di-assign ke role/user, terkait dengan order
- **order_stage_deadlines**: 3 stage per order (design/production/delivery), masing-masing punya due_at, warning_at, computed_status

---

## Database Tables

### `staff_tasks`
```sql
id uuid PK, entity_type text, entity_id uuid,
title text NOT NULL, description text,
assigned_role text, assigned_user_id uuid FK(app_users),
priority text DEFAULT 'normal',  -- low | normal | high
status text DEFAULT 'todo',      -- todo | in_progress | blocked | done
due_at timestamptz, completed_at timestamptz, blocked_reason text,
created_by uuid FK(app_users), created_at, updated_at
```

### `order_stage_deadlines`
```sql
id uuid PK, order_id uuid FK(orders),
stage text,    -- design | production | delivery
due_at timestamptz, warning_at timestamptz, completed_at timestamptz,
status text,   -- stored tapi di-recompute di handler
created_by uuid FK(app_users), created_at, updated_at
UNIQUE(order_id, stage)
```

---

## Backend — Worker Modules

### `worker/modules/task-handler.js`
Export: `createTaskHandler({ sbFetch, ok, err, respond })`
Returns: `async function handleTasks(request, env, origin, id, sub, user)`

Routes:
- `GET /tasks` — list dengan filter: status, due (today/overdue/week), role, entity_type, entity_id
- `POST /tasks` — create, wajib entity_type + entity_id + title
- `GET /tasks/:id` — single task, enriched
- `PATCH /tasks/:id` — update fields (title, desc, role, user, priority, status, due_at)
- `DELETE /tasks/:id`
- `POST /tasks/:id/complete` — set status=done, completed_at=now (idempotent)
- `POST /tasks/:id/block` — set status=blocked, requires body.reason
- `POST /tasks/:id/unblock` — set status=todo, clear blocked_reason

`enrichTasks()`: join order data (nomor_order, customer_nama, status) + user data (nama, role) via in() queries.

### `worker/modules/deadline-handler.js`
Export: `createDeadlineHandler({ sbFetch, ok, err, respond })`
Returns: `async function handleDeadlines(request, env, origin, orderId, mode, user)`

Routes:
- `GET /deadlines` — global list, filter by ?status= (overdue/warning/today/active/completed) dan ?stage=
  - Returns `{ summary: {total, overdue, warning, today, active, completed}, deadlines: [...] }`
  - `computeStatus()`: completed_at set → completed; due_at < now → overdue; warning_at <= now → warning; else active
- `GET /orders/:id/stage-deadlines` — scaffold 3 stages (null jika belum di-set)
  - Returns `{ order, stages: [{stage, due_at, warning_at, completed_at, computed_status, days_left}, ...] }`
- `PATCH /orders/:id/stage-deadlines` — upsert 1+ stage via PostgREST `?on_conflict=order_id,stage`
  - Body: `{stages: [{stage, due_at, warning_at?}]}` atau single object atau array
- `POST /orders/:id/stage-deadlines?action=complete&stage=X` — mark stage selesai

### Router mount (`worker/modules/router-compose.js`)
```js
// Stage deadlines (sebelum timelineMatch agar tidak terinterfer)
const stageDeadlineMatch = path.match(/^\/orders\/([^/]+)\/stage-deadlines$/);
if (stageDeadlineMatch) return handleDeadlines(..., stageDeadlineMatch[1], 'order', user);

// Tasks
const taskSubMatch = path.match(/^\/tasks\/([^/]+)\/(complete|block|unblock)$/);
if (taskSubMatch) return handleTasks(..., taskSubMatch[1], taskSubMatch[2], user);
const taskMatch = path.match(/^\/tasks(?:\/([^/]+))?$/);
if (taskMatch) return handleTasks(..., taskMatch[1] || null, null, user);

if (path === '/deadlines') return handleDeadlines(..., null, 'list', user);
```

---

## Frontend — Halaman Baru

### Halaman Tugas (`page-tasks`)
- Filter tabs: Semua / Todo / Dikerjakan / Blocked / Selesai / Overdue / Role Saya
- Search bar (`#task-srch`)
- Table: Judul, Order, Ditugaskan, Prioritas, Status, Tenggat, Aksi
- Aksi per row: Selesai / Block / Unblock / Edit / Hapus
- Modal `mo-task`: create/edit (judul, deskripsi, order search+hidden, prioritas, role, tenggat)
- Modal `mo-task-block`: textarea alasan block
- Permission: `tasks`

### Halaman Deadline (`page-deadlines`)
- 4 summary cards: Total / Overdue / Hari Ini / Selesai
- Filter tabs: Semua / Overdue / Warning / Hari Ini / Aktif / Selesai
- Dropdown filter stage (Semua/Design/Production/Delivery)
- Table: Order, Stage, Tenggat, Sisa, Status, Aksi (Edit + Selesai)
- Modal `mo-deadline-edit`: tampilkan order + stage, input due_at + warning_at (opsional)

---

## Frontend — Order Detail Integration

### Sections baru di `mo-ord` (sebelum "Catatan")

**Section "Stage Deadline"**:
- 3 baris (Desain/Produksi/Pengiriman)
- Tiap baris: stage name, due date, status badge, countdown (Xh lagi/hari ini/Xh lalu)
- Per-row edit button → `openDeadlineEdit(orderId, stage, dueAt, warningAt, nomorOrder)`
- Data dari `_ojStageDeadlines` (fetched parallel saat openOrd)

**Section "Tugas (N pending)"**:
- Tampilkan 1 task pending teratas (title, assignee, status badge)
- Tombol "+ Tambah" → `openAddTask(orderId)` (pre-fill order)
- Link "Lihat semua X tugas →" jika >1
- Data dari `_ojTasks` (fetched parallel saat openOrd)

**OVERDUE badge di order list**:
- Badge merah "OVERDUE" di kolom Status kalau order ada di `_ordOverdueSet`
- `_ordOverdueSet` diisi dari `/deadlines` fetch paralel di `loadOrders()`

### State variables baru (frontend)
```js
let _ojTasks = [];           // tasks untuk order yang sedang dibuka di modal
let _ojStageDeadlines = null; // stage deadlines untuk order yg dibuka
let _ordOverdueSet = new Set(); // set order_id yg punya deadline overdue
```

### openOrd() — 2 fetch tambahan
```js
// Paralel dengan items/payments/timeline/attachments:
api('GET', `/tasks?entity_type=order&entity_id=${id}`)    // → _ojTasks
api('GET', `/orders/${id}/stage-deadlines`)                // → _ojStageDeadlines
```

### openAddTask(orderId?)
Menerima optional orderId untuk pre-fill order search + hidden entity_id field.

### saveDeadlineEdit() — refresh order modal
Setelah save, jika `_oj.id === _dlEditOrderId`:
```js
api('GET', `/orders/${_dlEditOrderId}/stage-deadlines`).then(dlData => {
  _ojStageDeadlines = dlData; renderOrdModal();
}).catch(() => {});
```

### saveTask() — refresh order modal
Setelah save, jika `_oj.id === entityId`:
```js
api('GET', `/tasks?entity_type=order&entity_id=${entityId}`).then(td => {
  _ojTasks = Array.isArray(td) ? td : []; renderOrdModal();
}).catch(() => {});
```

---

## Permissions

- Permission key: `'tasks'`
- Default: `cs`, `design`, `production` dapat permission `tasks`
- Admin: `all` (covers everything)
- PAGE_PERM_MAP: tasks + deadlines → perm `'tasks'`
- Sidebar: "Tugas" + "Deadline" — keduanya `data-perm="tasks"`

---

## Commits
- `ab45315` feat: Phase 2 — Task Assignment + Stage Deadline (2.1-2.7)
- `4294204` fix(Phase 2.8): refresh order modal setelah save task/deadline
