-- Tambah 'order_done' ke check constraint source_type di journal_entries
-- source_type ini dipakai di orders-core-handler.js untuk pengakuan pendapatan

ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN ('order_payment','purchase','hutang_payment','transfer','manual','order_done'));
