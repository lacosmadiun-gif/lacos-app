
UPDATE orders SET order_type = 'produksi' WHERE order_type IN ('design_prod', 'file_prod');
UPDATE orders SET order_type = 'direct'   WHERE order_type = 'retail';

ALTER TABLE orders ADD CONSTRAINT orders_order_type_check
  CHECK (order_type = ANY (ARRAY['produksi'::text, 'direct'::text]));
;
