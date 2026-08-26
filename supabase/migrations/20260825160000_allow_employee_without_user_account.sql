-- Migration: Allow Employee Profiles Without App User Account
-- Description: Add nama column to employee_profiles, make user_id optional, backfill existing names

ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS nama TEXT;

ALTER TABLE public.employee_profiles
  ALTER COLUMN user_id DROP NOT NULL;

-- Backfill existing names from app_users
UPDATE public.employee_profiles e
SET nama = u.nama
FROM public.app_users u
WHERE e.user_id = u.id AND (e.nama IS NULL OR e.nama = '');

-- Allow user_id to be nullable on related HR tables
ALTER TABLE public.payroll_items
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS nama TEXT;

ALTER TABLE public.leave_requests
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.leave_requests
  ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE CASCADE;

ALTER TABLE public.overtime_requests
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.overtime_requests
  ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE CASCADE;

ALTER TABLE public.employee_loans
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.employee_loans
  ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE CASCADE;
