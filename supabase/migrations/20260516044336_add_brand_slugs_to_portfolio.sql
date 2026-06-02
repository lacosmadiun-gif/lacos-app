
ALTER TABLE portfolio
  ADD COLUMN IF NOT EXISTS brand_slugs text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS highlighted_brands text[] DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_portfolio_brand_slugs ON portfolio USING GIN (brand_slugs);
;
