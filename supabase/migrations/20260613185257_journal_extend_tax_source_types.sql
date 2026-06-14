ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment',
    'purchase',
    'hutang_payment',
    'transfer',
    'manual',
    'order_done',
    'order_ppn',
    'order_pph'
  ));

INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header)
VALUES
  ('2-1003', 'Hutang PPN',          'liability', 'kredit', 213, true, false),
  ('1-1400', 'Kredit Pajak PPh 23', 'asset',     'debit',  140, true, false)
ON CONFLICT (kode) DO NOTHING;

UPDATE chart_of_accounts
   SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '2-1000')
 WHERE kode = '2-1003' AND parent_id IS NULL;

UPDATE chart_of_accounts
   SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '1-1000')
 WHERE kode = '1-1400' AND parent_id IS NULL;;
