
-- Customers
CREATE TABLE customers (
  id         uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nama       text NOT NULL,
  telepon    text,
  email      text,
  alamat     text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_all" ON customers FOR ALL USING (true);

-- Orders
CREATE TABLE orders (
  id            uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nomor_order   text UNIQUE NOT NULL,
  customer_id   uuid REFERENCES customers(id) ON DELETE SET NULL,
  customer_nama text,
  status        text DEFAULT 'draft'
                  CHECK (status IN ('draft','confirmed','in_production','done','paid','cancelled')),
  diskon        numeric DEFAULT 0,
  catatan       text,
  created_at    timestamptz DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_all" ON orders FOR ALL USING (true);

CREATE INDEX idx_orders_status     ON orders(status);
CREATE INDEX idx_orders_created_at ON orders(created_at DESC);

-- Order Items
CREATE TABLE order_items (
  id           uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id     uuid REFERENCES orders(id) ON DELETE CASCADE NOT NULL,
  tipe         text NOT NULL CHECK (tipe IN ('produk','material','custom')),
  ref_id       uuid,
  nama         text NOT NULL,
  qty          numeric NOT NULL DEFAULT 1,
  harga_satuan numeric NOT NULL DEFAULT 0,
  created_at   timestamptz DEFAULT now()
);

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_all" ON order_items FOR ALL USING (true);

CREATE INDEX idx_order_items_order_id ON order_items(order_id);

-- Order Payments
CREATE TABLE order_payments (
  id         uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id   uuid REFERENCES orders(id) ON DELETE CASCADE NOT NULL,
  tipe       text NOT NULL CHECK (tipe IN ('dp','pelunasan','lunas')),
  nominal    numeric NOT NULL DEFAULT 0,
  catatan    text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE order_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_all" ON order_payments FOR ALL USING (true);

CREATE INDEX idx_order_payments_order_id ON order_payments(order_id);
;
