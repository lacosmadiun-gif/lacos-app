ALTER TABLE orders DROP CONSTRAINT orders_order_type_check;
UPDATE orders SET order_type = 'design_prod' WHERE order_type IN ('needs_design') OR order_type IS NULL;
UPDATE orders SET order_type = 'file_prod' WHERE order_type = 'file_check';
ALTER TABLE orders ADD CONSTRAINT orders_order_type_check CHECK (order_type = ANY (ARRAY['design_prod'::text, 'file_prod'::text, 'retail'::text]));;
