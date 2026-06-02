CREATE TABLE products (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nama text NOT NULL,
  lebar numeric,
  tinggi numeric,
  hpp numeric NOT NULL DEFAULT 0,
  harga_jual numeric NOT NULL DEFAULT 0,
  jumlah_pcs integer NOT NULL DEFAULT 1,
  items jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);;
