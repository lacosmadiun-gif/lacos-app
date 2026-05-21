# User Role System — Audit & Fix (2026-05-20)

## Arsitektur

- **`_userRole`**: string `'cs' | 'design' | 'production' | 'admin'`
- **`_userPermissions`**: string array dari JWT token payload
- **`hasPermission(perm)`**: `_userPermissions.includes('all') || _userPermissions.includes(perm)`
- **`_DEFAULT_PERMISSIONS`**: fallback jika token lama tidak punya permissions array
- **`resolveDefaultPermissionsClient(role)`**: dipakai dev panel saat switch role manual

Permission strings yang ada: `dashboard, penjualan, timeline, timeline_cs_actions, pelanggan, keuangan, produk, calc, katalog, settings, absensi`

## Gap Yang Dikonfirmasi (semua SUDAH DIFIX)

### HIGH
1. **`keuangan` hilang dari default CS permissions** — CS tidak bisa akses modul Keuangan
   - FIX: tambah `'keuangan'` ke `_DEFAULT_PERMISSIONS.cs` DAN `resolveDefaultPermissionsClient.cs`

2. **`_userRole === 'cs'` hard-coded di banyak tempat** — tidak respek custom roles
   - FIX: ganti semua cek `_userRole === 'cs'` di `renderOrdModal` dengan `hasPermission('keuangan')`
   - Impacted: `finBtn` visibility, `notaBtn` visibility, `isCS` flag, "Minta Revisi" button, item header tampilan

3. **`_DEFAULT_PERMISSIONS` dan `resolveDefaultPermissionsClient` tidak sinkron** — CS punya permission berbeda di dua tempat
   - FIX: sync kedua konstanta agar identik

### HIGH (Order Workflow)
4. **Direct order (`order_type: 'direct'`) tidak punya workflow khusus**
   - FIX: tambah `cs_direct` key di `ORDER_NEXT_MAP` di `order-workflow.js`:
     ```js
     cs_direct: {
       draft: { label: 'Konfirmasi Order', next: 'confirmed' },
       confirmed: { label: 'Tandai Selesai', next: 'done' },
     }
     ```
   - FIX: di `renderOrdModal` dan `rTimeline`: `const _ordRoleKey = (_userRole === 'cs' && o.order_type === 'direct') ? 'cs_direct' : _userRole`

## Batasan Yang Tidak Boleh Diubah

- **`hasPermission(perm)`** — fungsi ini adalah single source of truth untuk access control
- **`ORDER_STATUS_META` & `ORDER_NEXT_MAP`** di `order-workflow.js` — shared dengan Timeline
- **`_ordModalSource` flag** — `'penjualan' | 'timeline' | 'pembukuan'` — bedakan context modal
- Permission string `'all'` = superadmin, bypass semua cek
