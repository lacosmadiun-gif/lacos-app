-- Attendance policy, employee mapping, HR corrections, and payroll audit trail.
-- Additive migration: old Worker versions keep working while the new Worker rolls out.

ALTER TABLE public.attendance_device_users
  ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE SET NULL;

ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_att_device_users_employee
  ON public.attendance_device_users(employee_id);
CREATE INDEX IF NOT EXISTS idx_att_logs_employee_time
  ON public.attendance_logs(employee_id, punch_time);

-- Existing mappings remain valid and immediately gain their employee profile link.
UPDATE public.attendance_device_users du
SET employee_id = ep.id
FROM public.employee_profiles ep
WHERE du.employee_id IS NULL
  AND du.app_user_id IS NOT NULL
  AND ep.user_id = du.app_user_id;

UPDATE public.attendance_logs al
SET employee_id = ep.id
FROM public.employee_profiles ep
WHERE al.employee_id IS NULL
  AND al.app_user_id IS NOT NULL
  AND ep.user_id = al.app_user_id;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS attendance_start_time TIME NOT NULL DEFAULT '08:00',
  ADD COLUMN IF NOT EXISTS attendance_grace_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attendance_late_deduction_per_minute INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attendance_absence_consumes_leave BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS attendance_punctual_reward INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attendance_punctual_min_days INTEGER NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_attendance_grace_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_attendance_grace_check
      CHECK (attendance_grace_minutes BETWEEN 0 AND 240);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_attendance_late_rate_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_attendance_late_rate_check
      CHECK (attendance_late_deduction_per_minute >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_attendance_reward_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_attendance_reward_check
      CHECK (attendance_punctual_reward >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_attendance_min_days_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_attendance_min_days_check
      CHECK (attendance_punctual_min_days BETWEEN 1 AND 31);
  END IF;
END $$;

-- HR can correct a day without rewriting immutable raw punch logs.
CREATE TABLE IF NOT EXISTS public.attendance_day_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employee_profiles(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'present', 'late', 'incomplete', 'leave', 'sick', 'permission',
    'duty', 'absent', 'holiday', 'off'
  )),
  check_in TIMESTAMPTZ,
  check_out TIMESTAMPTZ,
  note TEXT,
  created_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, attendance_date)
);

-- Company-wide calendar overrides the recurring work-week setting.
CREATE TABLE IF NOT EXISTS public.attendance_calendar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calendar_date DATE NOT NULL UNIQUE,
  day_type TEXT NOT NULL CHECK (day_type IN ('holiday', 'workday')),
  name TEXT,
  created_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS late_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS late_deduction NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS leave_quota_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unpaid_absent_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attendance_reward NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attendance_details JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Idempotency ledger: re-finalizing a payroll can restore the exact quota first.
CREATE TABLE IF NOT EXISTS public.payroll_attendance_leave_deductions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id UUID NOT NULL REFERENCES public.payrolls(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employee_profiles(id) ON DELETE CASCADE,
  days INTEGER NOT NULL CHECK (days > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (payroll_id, employee_id)
);

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'attendance_day_adjustments',
    'attendance_calendar',
    'payroll_attendance_leave_deductions'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', table_name);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', table_name);
    EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', table_name);
    EXECUTE format(
      'CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END $$;
