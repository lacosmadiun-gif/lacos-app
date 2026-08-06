-- Migration: Create media_ocr table for storing text-in-image OCR index
create table if not exists public.media_ocr (
  url text primary key,
  key text not null,
  ocr_text text default '',
  created_at timestamptz default now()
);

-- Index for searching ocr_text
create index if not exists idx_media_ocr_key on public.media_ocr(key);
