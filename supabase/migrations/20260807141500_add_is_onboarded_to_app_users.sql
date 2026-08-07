-- Migration: Add is_onboarded column to app_users table
ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS is_onboarded BOOLEAN DEFAULT false;

-- Existing active users are already onboarded
UPDATE public.app_users SET is_onboarded = true WHERE active = true AND is_onboarded IS FALSE;
