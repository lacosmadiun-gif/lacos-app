-- Migration: Create HR & Payroll Module Tables
-- Description: Employee Profiles, Payrolls, Payroll Items, Leave Requests, Overtime Requests, Employee Loans
-- Hardening: RLS Enabled, Service Role Full Privileges, Anon/Authenticated Revoked

-- 1. Employee Profiles
CREATE TABLE IF NOT EXISTS public.employee_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES public.app_users(id) ON DELETE CASCADE,
  nik TEXT UNIQUE,
  ktp_no TEXT,
  address TEXT,
  emergency_contact TEXT,
  bank_name TEXT,
  bank_account TEXT,
  employment_status TEXT DEFAULT 'contract' CHECK (employment_status IN ('permanent', 'contract', 'freelance', 'intern')),
  join_date DATE,
  contract_end_date DATE,
  leave_quota INT DEFAULT 12,
  basic_salary NUMERIC(15,2) DEFAULT 0,
  allowance NUMERIC(15,2) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Payrolls Header
CREATE TABLE IF NOT EXISTS public.payrolls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  period_year INT NOT NULL,
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'paid')),
  total_amount NUMERIC(15,2) DEFAULT 0,
  created_by UUID REFERENCES public.app_users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (period_month, period_year)
);

-- 3. Payroll Items (Per Employee)
CREATE TABLE IF NOT EXISTS public.payroll_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id UUID NOT NULL REFERENCES public.payrolls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.app_users(id),
  basic_salary NUMERIC(15,2) DEFAULT 0,
  allowance NUMERIC(15,2) DEFAULT 0,
  overtime_pay NUMERIC(15,2) DEFAULT 0,
  spk_incentives NUMERIC(15,2) DEFAULT 0,
  attendance_deduction NUMERIC(15,2) DEFAULT 0,
  loan_deduction NUMERIC(15,2) DEFAULT 0,
  net_salary NUMERIC(15,2) DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Leave Requests
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id),
  leave_type TEXT NOT NULL CHECK (leave_type IN ('annual', 'sick', 'permission', 'unpaid')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  duration_days INT NOT NULL DEFAULT 1,
  reason TEXT,
  attachment_url TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  approved_by UUID REFERENCES public.app_users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Overtime Requests (SPKL)
CREATE TABLE IF NOT EXISTS public.overtime_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id),
  order_id UUID REFERENCES public.orders(id),
  date DATE NOT NULL,
  duration_hours NUMERIC(4,1) NOT NULL DEFAULT 1,
  reason TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  approved_by UUID REFERENCES public.app_users(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Employee Loans (Kasbon)
CREATE TABLE IF NOT EXISTS public.employee_loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id),
  total_amount NUMERIC(15,2) NOT NULL,
  monthly_deduction NUMERIC(15,2) NOT NULL,
  remaining_amount NUMERIC(15,2) NOT NULL,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'paid_off')),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. RLS Hardening for Backend-Owned Tables
DO $$
DECLARE
  table_name text;
  hr_tables text[] := ARRAY[
    'employee_profiles',
    'payrolls',
    'payroll_items',
    'leave_requests',
    'overtime_requests',
    'employee_loans'
  ];
BEGIN
  FOREACH table_name IN ARRAY hr_tables LOOP
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', table_name);
      EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', table_name);
      EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', table_name);
      EXECUTE format('CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', table_name);
    END IF;
  END LOOP;
END $$;
