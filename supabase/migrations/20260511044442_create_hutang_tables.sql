
CREATE TABLE hutang (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  purchase_id uuid REFERENCES purchases(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES suppliers(id),
  total_amount numeric NOT NULL DEFAULT 0,
  paid_amount numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid')),
  due_date date,
  catatan text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE hutang_payments (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  hutang_id uuid REFERENCES hutang(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  paid_date date NOT NULL DEFAULT CURRENT_DATE,
  catatan text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE hutang ENABLE ROW LEVEL SECURITY;
ALTER TABLE hutang_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_all_hutang" ON hutang FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "service_all_hutang_payments" ON hutang_payments FOR ALL USING (true) WITH CHECK (true);
;
