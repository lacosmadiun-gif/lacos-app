
ALTER TABLE purchases 
ADD COLUMN nomor_purchase VARCHAR(20) UNIQUE;

CREATE INDEX idx_purchases_nomor_purchase ON purchases(nomor_purchase);
;
