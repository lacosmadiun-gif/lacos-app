CREATE TABLE IF NOT EXISTS pembukuan (
  id         uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tanggal    timestamptz NOT NULL DEFAULT now(),
  tipe       text        NOT NULL CHECK (tipe IN ('inflow','outflow')),
  nominal    numeric     NOT NULL DEFAULT 0,
  hpp        numeric     NOT NULL DEFAULT 0,
  profit     numeric     GENERATED ALWAYS AS (nominal - hpp) STORED,
  keterangan text,
  ref_id     uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE pembukuan ENABLE ROW LEVEL SECURITY;;
