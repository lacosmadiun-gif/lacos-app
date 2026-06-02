# User Manager Permission Acceptance Plan

Tanggal: 2026-05-25

## Tujuan

Benahi cara sistem menerima, menyimpan, menyegarkan, dan menegakkan permission. Fokus utamanya bukan tampilan User Manager, tetapi RBAC end-to-end dari database, token, worker route, sampai UI.

## Konteks Saat Ini

- Login membaca permission dari `app_users -> roles.permissions`, lalu memasukkan permissions ke access token dan refresh token.
- Frontend memakai `_userPermissions` dan `hasPermission(perm)` untuk menampilkan/menyembunyikan menu.
- Backend punya `hasPermission(payload, perm)`, tetapi banyak protected route hanya butuh login dan belum cek permission modul.
- Permission `user_manager` ada di UI, tetapi endpoint `/users` dan `/roles` masih hanya menerima `all`.
- `/auth/refresh` membuat access token baru dari permission lama di refresh token, bukan re-query database.

## Masalah Utama

1. Permission di token adalah snapshot terlalu lama.
   - Jika role user diubah, session aktif tetap membawa permission lama.
   - Jika user dinonaktifkan, refresh token masih bisa memperpanjang akses selama belum expired.

2. UI gating tidak sama dengan backend authorization.
   - Menu disembunyikan dengan `data-perm`, tetapi API bisnis banyak yang masih cukup `requireAuth`.
   - User yang tahu endpoint berpotensi call API langsung selama login.

3. `user_manager` belum punya arti backend.
   - Role dengan permission `user_manager` bisa melihat halaman, tetapi `/users` dan `/roles` tetap 403 karena wajib `all`.

4. Escalation guard belum lengkap.
   - Custom role bisa menyimpan permission tidak dikenal.
   - API role bisa menerima `all` tanpa aturan khusus.
   - Admin terakhir bisa berisiko kehilangan akses lewat perubahan role/permissions yang belum dilindungi penuh.

## Prinsip Desain Target

- Database adalah source of truth permission terbaru.
- Token boleh membawa permission untuk performa, tetapi refresh harus re-query DB.
- Backend authorization wajib berdiri sendiri; UI hanya convenience.
- Permission `all` adalah superadmin dan tidak boleh bisa dibuat/dihapus oleh role delegasi.
- Permission `user_manager` jika dipakai harus dibatasi untuk user/role non-admin.

## Rencana Implementasi

### Phase 1 - Normalize permission helpers

1. Tambah constant allowlist permission di worker.
   - Sinkron dengan `ALL_PERMISSIONS` frontend.
   - Sertakan semua permission aktif: `dashboard`, `penjualan`, `timeline`, `timeline_cs_actions`, `timeline_design_actions`, `timeline_production_actions`, `pelanggan`, `keuangan`, `pengadaan`, `database`, `supplier`, `produk`, `calc`, `katalog`, `settings`, `marketing`, `user_manager`, `absensi`, `tasks`.

2. Tambah `CHILD_IMPLIES_PARENT` map — sub-permission otomatis grant parent read:
   ```js
   const CHILD_IMPLIES_PARENT = {
     'penjualan_write':            'penjualan',
     'penjualan_confirm':          'penjualan',
     'penjualan_delete':           'penjualan',
     'keuangan_write':             'keuangan',
     'database_write':             'database',
     'timeline_cs_actions':        'timeline',
     'timeline_design_actions':    'timeline',
     'timeline_production_actions':'timeline',
   };
   ```
   Contoh: user punya `penjualan_write` tapi tidak punya `penjualan` → `hasPermission(user, 'penjualan')` tetap `true` karena child implies parent.

3. Tambah `PERMISSION_ALIASES` untuk backward compat jika key di-rename di masa depan:
   ```js
   const PERMISSION_ALIASES = {
     // 'key_lama': 'key_baru'  — token lama masih valid
   };
   // Contoh kalau 'database' di-rename ke 'bahan_baku':
   // 'database': 'bahan_baku'
   ```

4. Tambah helper worker (update `hasPermission` untuk support implies + aliases):
   - `normalizePermissions(value)` — pastikan selalu array, filter unknown
   - `isSuperAdmin(user)` — cek `all`
   - `hasPermission(user, perm)` — cek langsung + via `CHILD_IMPLIES_PARENT` + via `PERMISSION_ALIASES`
   - `hasAnyPermission(user, perms)` — cek salah satu
   - `requirePermission(user, perm, origin)` — return 403 response jika tidak punya
   - `requireAnyPermission(user, perms, origin)`

5. Pastikan helper menolak tipe permission yang bukan array.

6. Hapus `dashboard` dari `ALLOWED_PERMISSIONS` — `dashboard` selalu diberikan otomatis ke semua user yang login, tidak perlu jadi toggleable permission. Jika ada `dashboard` di token lama, masuk `PERMISSION_ALIASES` atau diabaikan saja (tidak merugikan).

### Phase 2 - Re-query DB on refresh/session

1. Buat helper `loadAuthzUser(env, userId)`.
   - Query `app_users?id=eq.${userId}&select=*,roles(id,nama,permissions)`.
   - Return `{ userId, email, role, nama, active, role_id, permissions }`.
   - Permission priority target: `roles.permissions` jika `role_id` valid, fallback `role_permissions`, fallback default role legacy.

2. Update `/auth/refresh`.
   - Verify refresh token hanya untuk identitas.
   - Re-query `loadAuthzUser`.
   - Tolak jika `active === false`.
   - Issue access token dengan permission terbaru.
   - **[Wajib] Rotate refresh token**: revoke refresh token lama, issue refresh token baru sekaligus. Jika refresh token bocor, attacker hanya bisa pakai sekali sebelum ter-revoke.
   - Saat revoke token ke KV, set TTL KV = sisa TTL token (bukan fixed value) supaya entry lama otomatis cleanup dan KV tidak bloat.

3. Update `/auth/me`.
   - Re-query DB: cek `active` + ambil permission terbaru dari `roles.permissions`.
   - Return latest permissions, bukan payload lama dari token.

4. Turunkan `ACCESS_TOKEN_TTL` dari 8 jam ke **15–30 menit**.
   - Saat ini user yang di-deactivate masih bisa hit API sampai 8 jam (access token tidak di-cek ke DB tiap request — hanya verifikasi JWT).
   - TTL pendek memperkecil window eksploitasi tanpa merusak UX karena refresh token akan auto-renew access token secara transparan.
   - Fix komentar stale line 465 `worker/index.js`: komentar tulis "15 menit" tapi nilai aktual masih 8 jam.

5. `requireAuth` — tambah fast-path check `active` dari DB untuk endpoint sensitif (opsional):
   - Untuk endpoint `/users`, `/roles`, `/finance/*`: setelah verify token, query `app_users?id=eq.${userId}&select=active` dan tolak jika `false`.
   - Trade-off: 1 extra DB query per request sensitif, tapi TTL pendek sudah cukup untuk endpoint biasa.

### Phase 3 - Backend route permission map

1. Tambah permission check per route/handler.
   - `/users`, `/roles`: `all` atau `user_manager` dengan batasan khusus.
   - `/finance`, `/pembukuan`, `/hutang`: `keuangan`.
   - `/orders`, `/timeline-orders`, `/orders/*`: minimal `penjualan` atau `timeline` sesuai endpoint.
   - `/materials`: `database`.
   - `/suppliers`: `supplier`.
   - `/products`, `/product-variants`, `/finishing-options`: `produk`.
   - `/customers`: `pelanggan`.
   - `/purchases`: `pengadaan`.
   - `/portfolio`, `/articles`, `/media/*`, `/brand-logos`, `/ai/generate-article`, `/leads`: `marketing`.
   - `/attendance/*`: `absensi`.
   - `/tasks`, `/deadlines`: `tasks`.
   - `/settings`: `settings` or `all`.
   - Note: `/leads` saat ini ada di `router-compose.js` tapi tidak ada permission check — siapapun yang login bisa akses.

2. Jangan hanya rely pada frontend `data-perm`.

3. Untuk endpoint campuran seperti order detail yang dibuka dari pembukuan/timeline, definisikan read vs write permission:
   - read order: `penjualan` or `timeline` or `keuangan`.
   - write order: `penjualan`.
   - payment section: `keuangan`.
   - task/deadline: `tasks`.

### Phase 4 - Define User Manager delegation rules

1. Pilih model.
   - Opsi A: User Manager hanya untuk `all`. Jika ini dipilih, hapus `user_manager` dari `ALL_PERMISSIONS`.
   - Opsi B: `user_manager` boleh didelegasikan. Jika ini dipilih, backend harus membatasi privilege escalation.

2. Jika opsi B:
   - `user_manager` boleh `GET /users` dan `GET /roles`.
   - `user_manager` boleh update user biasa.
   - `user_manager` tidak boleh:
     - memberi role dengan permission `all`,
     - mengubah role yang memiliki `all`,
     - membuat role dengan `all`,
     - menghapus atau mengedit system role,
     - mengubah dirinya sendiri menjadi lebih tinggi,
     - menonaktifkan admin atau admin terakhir.
   - Hanya `all` yang boleh mengelola admin/superadmin.

3. Tambah backend guard:
   - `roleHasAll(env, roleId)`
   - `countActiveSuperAdmins(env)`
   - `assertNoLastAdminDemotion(...)`
   - `assertCanManageTargetRole(actor, targetRole)`

### Phase 5 - Validate roles input

1. `POST /roles`.
   - Validate `nama` non-empty.
   - Validate `permissions` array.
   - Filter/deny unknown permissions.
   - Deny `all` unless actor is `all`.

2. `PUT /roles/:id`.
   - Load existing role.
   - For `is_system`, decide whether permissions can be changed.
   - Prevent removing `all` from last admin-capable role if it would strand access.
   - Deny unknown permissions (filter pakai `ALLOWED_PERMISSIONS`).

3. `DELETE /roles/:id`.
   - **[Guard]** Cek apakah masih ada `app_users` yang punya `role_id` sama. Jika ada → tolak 422 dengan pesan berapa user yang masih pakai role itu.
   - Prevent delete `is_system` role.

4. `/users/:id`.
   - Validate target exists.
   - Validate `role_id` exists or explicitly allow null.
   - Prevent self deactivate.
   - Prevent last admin demotion/deactivation.
   - Update legacy `role` string if still used elsewhere, or formally mark it legacy.

5. **[Audit log]** Setiap perubahan di `/users/:id` dan `/roles/:id`, insert ke tabel audit sederhana atau log via `console.error` ke Cloudflare Logs minimal:
   - Actor (user_id + email yang melakukan perubahan).
   - Target (user/role yang diubah).
   - Field yang berubah: `role_id`, `active`, `permissions`.
   - Value before → after.
   - Timestamp.
   - Opsi implementasi ringan: insert ke `order_timeline` style — buat tabel `permission_audit_log (id, actor_id, actor_email, action, target_type, target_id, before jsonb, after jsonb, created_at)` di migration lokal, atau pakai `console.error` structured log ke Cloudflare Logpush dulu sebagai MVP.

### Phase 6 - User onboarding

1. Decide onboarding path.
   - Option A: keep Supabase Dashboard invite, add trigger `auth.users -> app_users`.
   - Option B: implement `POST /users` using Supabase Admin API invite/create and insert `app_users`.

2. Recommended:
   - `POST /users` accepts `{ email, nama, role_id }`.
   - Worker calls Supabase Admin invite/create user.
   - Worker upserts `app_users`.
   - UI `Tambah User` becomes real modal.

3. Add fallback sync endpoint if needed:
   - `POST /users/sync-auth` admin-only to insert missing `app_users` from `auth.users`.

### Phase 3.5 - Sub-permission Granularity (Opsi A)

**Keputusan**: Pakai sub-permission suffix per modul. Backend tetap flat array string. Grouping hanya urusan UI render.

#### Sub-permission yang ditambah

| Parent | Sub-key | Arti |
|---|---|---|
| `penjualan` | `penjualan_write` | Buat & edit order (draft) |
| `penjualan` | `penjualan_confirm` | Advance status order |
| `penjualan` | `penjualan_delete` | Cancel / hapus order |
| `keuangan` | `keuangan_write` | Tambah & hapus payment / transaksi |
| `database` | `database_write` | Edit stok & opname bahan baku |
| `pengadaan` | `pengadaan_approve` | Confirm PO (opsional, bisa fase berikutnya) |

Module tanpa sub-permission (single toggle): `pelanggan`, `produk`, `supplier`, `settings`, `marketing`, `user_manager`, `absensi`, `tasks`, `calc`, `katalog`.

Note: `timeline_cs_actions`, `timeline_design_actions`, `timeline_production_actions` sudah ada dan ikut pola ini.

#### Perubahan backend (`worker/index.js`)

1. Tambah `ALLOWED_PERMISSIONS` constant (sinkron dengan frontend `PERMISSION_GROUPS`):
   ```js
   const ALLOWED_PERMISSIONS = [
     'dashboard','penjualan','penjualan_write','penjualan_confirm','penjualan_delete',
     'timeline','timeline_cs_actions','timeline_design_actions','timeline_production_actions',
     'pelanggan','keuangan','keuangan_write','pengadaan','database','database_write',
     'supplier','produk','calc','katalog','settings','marketing',
     'user_manager','absensi','tasks',
   ];
   ```

2. Tambah helper `hasAnyPermission(user, perms)`.

3. Update check per route (dilanjutkan di Phase 3 route map):
   - `POST /orders`, `PUT /orders/:id` → butuh `penjualan_write` atau `all`
   - `DELETE /orders/:id`, status → cancelled → butuh `penjualan_delete` atau `all`
   - Advance status → butuh `penjualan_confirm` atau `all`
   - `POST /orders/:id/payments`, `DELETE /orders/:id/payments` → butuh `keuangan_write` atau `all`
   - Opname / edit stok material → butuh `database_write` atau `all`

4. Update `resolveDefaultPermissions` fallback agar sinkron dengan list baru.

5. Update Phase 5 validation: filter permission unknown pakai `ALLOWED_PERMISSIONS`.

#### Perubahan frontend

1. Ganti `ALL_PERMISSIONS` flat array → `PERMISSION_GROUPS` bertingkat:
   ```js
   const PERMISSION_GROUPS = [
     { label: 'Penjualan', parent: 'penjualan', children: [
       { key: 'penjualan_write',   label: 'Buat & edit order' },
       { key: 'penjualan_confirm', label: 'Konfirmasi / advance status' },
       { key: 'penjualan_delete',  label: 'Hapus & batalkan order' },
     ]},
     { label: 'Timeline', parent: 'timeline', children: [
       { key: 'timeline_cs_actions',         label: 'Aksi CS' },
       { key: 'timeline_design_actions',     label: 'Aksi Design' },
       { key: 'timeline_production_actions', label: 'Aksi Produksi' },
     ]},
     { label: 'Keuangan', parent: 'keuangan', children: [
       { key: 'keuangan_write', label: 'Tambah & hapus transaksi / payment' },
     ]},
     { label: 'Bahan Baku', parent: 'database', children: [
       { key: 'database_write', label: 'Edit stok & opname' },
     ]},
     // Single-toggle (tanpa children):
     { label: 'Pelanggan',    parent: 'pelanggan',    children: [] },
     { label: 'Produk',       parent: 'produk',       children: [] },
     { label: 'Pengadaan',    parent: 'pengadaan',    children: [] },
     { label: 'Supplier',     parent: 'supplier',     children: [] },
     { label: 'Calculator',   parent: 'calc',         children: [] },
     { label: 'Katalog Publik', parent: 'katalog',    children: [] },
     { label: 'Settings',     parent: 'settings',     children: [] },
     { label: 'Marketing',    parent: 'marketing',    children: [] },
     { label: 'User Manager', parent: 'user_manager', children: [] },
     { label: 'Absensi',      parent: 'absensi',      children: [] },
     { label: 'Tasks',        parent: 'tasks',        children: [] },
   ];
   ```

2. Tambah `hasPermission` check di modal/tombol:
   - Tombol `+ Order Baru` → `penjualan_write`
   - Tombol advance status → `penjualan_confirm`
   - Tombol `Batalkan / Hapus` → `penjualan_delete`
   - Tombol `+ Catat Bayar` → `keuangan_write`

### Phase 7 - Frontend cleanup

1. Fix `isMe` in `rUsersList`.
   - Current code compares `u.id === _userPermissions._userId`, but `_userPermissions` is an array.
   - Use `_currentUserId`.

2. Fix `ALL_PERMISSIONS` → ganti ke `PERMISSION_GROUPS` dengan struktur accordion.

   **UI Accordion (harmonica) untuk form role/user permission:**
   - Tiap group render sebagai card collapsible dengan toggle `[+]` / `[-]` di kanan header.
   - Default: semua grup **collapsed** kecuali grup yang sudah punya permission aktif.
   - Header group menampilkan summary: jumlah permission aktif dalam grup (misal `"Penjualan — 2/4"`).
   - Saat expanded: parent toggle + sub-checkbox muncul indent di bawahnya.
   - Parent off → sub-checkbox disabled + grayed out otomatis.
   - Sub-checkbox on → parent otomatis on juga.
   - Module tanpa children: render hanya satu baris toggle, tidak ada expand.

   Contoh render satu grup:
   ```
   [+] Penjualan — 1/4           ← collapsed, klik untuk expand
   
   [-] Penjualan — 1/4           ← expanded
       [✓] Lihat order & modal   ← parent (key: penjualan)
           [✓] Buat & edit       ← child (key: penjualan_write)
           [☐] Konfirmasi status ← child (disabled jika parent off)
           [☐] Hapus / batalkan  ← child
   ```

   **Role Preset button** di atas form (quick-fill):
   ```
   Preset: [Admin] [CS] [Design] [Produksi] [Kasir] [Kosongkan]
   ```
   Klik preset → auto-centang sesuai template, masih bisa manual adjust.

3. Fix `absensi` dan `tasks` — tambahkan ke `PERMISSION_GROUPS` (sekarang missing dari `ALL_PERMISSIONS` flat, sudah dipakai di kode tapi tidak bisa di-assign via UI).

4. Escape role labels passed to custom select.
   - Role names are admin input; use escaped label or safe DOM rendering.

5. When saving own role/name:
   - After success, call `/auth/me` or force refresh to sync UI permission.
   - If own permission no longer includes current page, navigate to first allowed page.

6. **[Tab visibility re-sync]** Re-fetch `/auth/me` saat tab kembali aktif (visibility change):
   ```js
   document.addEventListener('visibilitychange', async () => {
     if (document.visibilityState === 'visible') {
       try {
         const me = await api('GET', '/auth/me');
         _userPermissions = me.permissions || [];
         _currentUserId   = me.userId || '';
         applyPermVisibility(); // re-render nav + sembunyikan elemen
       } catch { /* silent — kalau 401 biarkan interceptor handle */ }
     }
   });
   ```
   Ini murah (satu request saat user kembali ke tab) dan langsung terasa jika admin mengubah permission user lain saat user sedang buka tab lain.

7. **Hapus `dashboard` dari UI permission manager** — `dashboard` selalu diberikan otomatis ke semua user yang login, tidak perlu jadi toggleable. Jika dimasukkan ke `PERMISSION_GROUPS`, bisa di-uncheck oleh admin dan menyebabkan user tidak bisa akses apapun. Solusi: hardcode `dashboard` selalu `true` di `hasPermission`, hilangkan dari list UI.

8. Show clear label for delegated mode:
   - Admin role management vs User Manager limited management.

## Test Plan

### Manual/API tests

1. Login admin, access `/users` and `/roles`: success.
2. Create role `User Manager` with `user_manager`, no `all`.
3. Login user manager:
   - Can open page if model B.
   - Cannot create/edit role with `all`.
   - Cannot assign admin role.
   - Cannot edit admin user.
4. Demote active user role:
   - Refresh should return latest permission.
   - Hidden menu updates setelah tab di-minimize lalu dibuka lagi (visibility re-sync).
5. Deactivate active user:
   - `/auth/refresh` harus fail karena re-query DB.
   - Access token lama max valid sesuai TTL baru (15–30 menit).
6. Non-permitted user calls direct API:
   - `/finance/*` without `keuangan` returns 403.
   - `/materials` without `database` returns 403.
   - `/media/upload` without `marketing` returns 403.
   - `/leads` without `marketing` returns 403.
7. Sub-permission implies parent:
   - User dengan hanya `penjualan_write` (tanpa `penjualan`) tetap bisa GET `/orders`.
   - User dengan hanya `penjualan` (tanpa `penjualan_write`) mendapat 403 saat POST `/orders`.
8. Refresh token rotation:
   - Gunakan refresh token lama setelah rotate → harus 401.
   - Refresh token baru dari response rotate → bisa dipakai.
9. Role deletion guard:
   - Coba hapus role yang masih dipakai user → harus ditolak 422.
   - Hapus role yang tidak dipakai → berhasil.
10. Audit log:
    - Ubah permission role → ada entry di audit log.
    - Deactivate user → ada entry di audit log.

### Regression checks

1. Existing admin local seed still works:
   - `admin@local.test / password123`.
2. Legacy users dengan hanya `role` string tetap dapat fallback permissions.
3. Frontend navigation tetap sembunyikan halaman yang tidak diizinkan.
4. Order modal tetap handle cross-module read/write permissions.
5. User dengan `penjualan_write` + `keuangan_write` (tanpa parent explicit) tetap bisa buka modal order dan catat payment.

## Known Files To Touch

- `worker/index.js`
  - Tambah `ALLOWED_PERMISSIONS` constant (hapus `dashboard` dari list toggleable).
  - Tambah `CHILD_IMPLIES_PARENT` map.
  - Tambah `PERMISSION_ALIASES` map (kosong dulu, siap untuk future rename).
  - Update `hasPermission` untuk support implies + aliases.
  - Tambah `hasAnyPermission` helper.
  - Update `resolveDefaultPermissions` fallback agar sinkron dengan permission baru.
  - Tambah `loadAuthzUser(env, userId)`.
  - Update `/auth/refresh`: re-query DB + rotate refresh token + KV TTL = sisa token TTL.
  - Update `/auth/me`: re-query DB, return latest permissions.
  - Turunkan `ACCESS_TOKEN_TTL` ke 15–30 menit. Fix komentar stale line 465.
  - Update `/users` dan `/roles` untuk terima `user_manager` (Phase 4).
  - Tambah `DELETE /roles/:id` guard: cek user masih pakai role.
  - Tambah per-route permission check (Phase 3 dan 3.5) termasuk `/leads` → `marketing`.
  - Tambah audit log insert di setiap perubahan `/users/:id` dan `/roles/:id`.
- `worker/modules/router-compose.js`
  - Titik injection permission guard sebelum dispatch ke handler.
  - Keputusan arsitektur: guard di level ini (recommended) vs ubah signature semua handler.
- `frontend/index.html`
  - Ganti `ALL_PERMISSIONS` flat array → `PERMISSION_GROUPS` bertingkat (accordion +/-).
  - Hapus `dashboard` dari list toggleable — hardcode selalu granted.
  - Tambah `absensi` dan `tasks` yang sekarang missing dari UI tapi sudah dipakai di kode.
  - Tambah role preset button (CS, Design, Produksi, Kasir, Kosongkan).
  - Fix `isMe` bug: `_userPermissions._userId` → `_currentUserId`.
  - Tambah `hasPermission` check per tombol aksi (write/confirm/delete).
  - Own-user sync setelah save.
  - Tambah `visibilitychange` listener untuk re-sync permission saat tab kembali aktif.
- `supabase/migrations/*`
  - Optional trigger untuk `auth.users -> app_users`.
- `supabase/seed.sql`
  - Seed role permissions harus sinkron dengan `ALLOWED_PERMISSIONS` worker.

## Recommended First Task Next Session

Start with backend safety:

1. Add permission allowlist + normalize helper in `worker/index.js`.
2. Add `loadAuthzUser(env, userId)`.
3. Update `/auth/refresh` and `/auth/me` to re-query DB and enforce `active`.
4. Add minimal tests/manual curl plan before broad route permission mapping.

This gives immediate risk reduction without changing all business modules at once.
