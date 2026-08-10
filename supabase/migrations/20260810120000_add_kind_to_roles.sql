-- Fungsional category untuk role, terpisah dari `nama` (free-text, admin-editable).
-- `nama` tetap label tampilan; `kind` adalah kunci stabil yang dipakai order-workflow
-- (Kanban action buttons, dashboard bucket, notifikasi realtime) supaya tidak lagi
-- menebak kategori dari substring nama role.
ALTER TABLE roles ADD COLUMN kind TEXT CHECK (kind IN ('admin','cs','design','production'));

UPDATE roles SET kind = 'admin'      WHERE nama = 'Admin'            AND is_system = true;
UPDATE roles SET kind = 'cs'         WHERE nama = 'Customer Service' AND is_system = true;
UPDATE roles SET kind = 'design'     WHERE nama = 'Designer'         AND is_system = true;
UPDATE roles SET kind = 'production' WHERE nama = 'Production'       AND is_system = true;
