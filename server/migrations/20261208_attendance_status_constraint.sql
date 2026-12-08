-- Migration: 20261208_attendance_status_constraint.sql
-- Aligns the attendance_daily_summary.status CHECK constraint with the statuses
-- the application actually writes.
--
-- The original 20261118_attendance_biometric_module.sql created the column with:
--   CHECK (status IN ('Present','Late','Half-Day','Absent','Leave','Holiday','Weekend'))
-- but the app also writes 'Weekend Duty' and 'Overtime'. A fresh database built
-- from migrations would therefore reject those inserts.
--
-- Idempotent: safe to run multiple times. It drops any existing CHECK constraint
-- that governs the status column and re-adds the canonical one.
--
-- Run with a migration account and ON_ERROR_STOP; the transaction is all-or-nothing.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE public.attendance_daily_summary IN ACCESS EXCLUSIVE MODE;

-- 1. Drop any existing CHECK constraint that governs the status column.
DO $$
DECLARE
  con_name text;
BEGIN
  FOR con_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE rel.relname = 'attendance_daily_summary'
      AND nsp.nspname = 'public'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.attendance_daily_summary DROP CONSTRAINT IF EXISTS %I', con_name);
  END LOOP;
END $$;

-- 2. Re-add the constraint with every status the application can write.
ALTER TABLE public.attendance_daily_summary
  ADD CONSTRAINT attendance_daily_summary_status_check
  CHECK (status IN (
    'Present',
    'Late',
    'Half-Day',
    'Absent',
    'Leave',
    'Holiday',
    'Weekend',
    'Weekend Duty',
    'Overtime'
  )) NOT VALID;

ALTER TABLE public.attendance_daily_summary
  VALIDATE CONSTRAINT attendance_daily_summary_status_check;

COMMIT;
