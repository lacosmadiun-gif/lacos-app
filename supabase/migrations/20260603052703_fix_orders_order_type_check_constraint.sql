ALTER TABLE orders DROP CONSTRAINT orders_order_type_check;
ALTER TABLE orders ADD CONSTRAINT orders_order_type_check CHECK (order_type = ANY (ARRAY['design_prod'::text, 'file_prod'::text, 'retail'::text, 'direct'::text]));;
