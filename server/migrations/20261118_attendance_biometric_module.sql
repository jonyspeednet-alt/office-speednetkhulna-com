-- Migration: 20261118_attendance_biometric_module.sql
-- Description: Schema for ZKTeco SenseFace 3A (ADMS Push) Attendance & Access Control System
-- Idempotent & additive: safe to run multiple times without data loss.

-- 1. Link users table with Biometric/SenseFace Pin (User ID on the terminal)
ALTER TABLE users ADD COLUMN IF NOT EXISTS biometric_pin VARCHAR(50) UNIQUE;
CREATE INDEX IF NOT EXISTS idx_users_biometric_pin ON users (biometric_pin);

-- 2. Biometric Devices Inventory & Status Tracking
CREATE TABLE IF NOT EXISTS biometric_devices (
  id SERIAL PRIMARY KEY,
  serial_number VARCHAR(100) NOT NULL UNIQUE,
  device_name VARCHAR(100) NOT NULL,
  model VARCHAR(100) NOT NULL DEFAULT 'SenseFace 3A',
  ip_address VARCHAR(45) NULL,
  mac_address VARCHAR(50) NULL,
  firmware_version VARCHAR(100) NULL,
  location VARCHAR(150) NOT NULL DEFAULT 'Main Office Entrance',
  purpose VARCHAR(50) NOT NULL DEFAULT 'Access & Attendance' CHECK (purpose IN ('Access & Attendance', 'Access Only', 'Attendance Only')),
  track_attendance BOOLEAN NOT NULL DEFAULT TRUE,
  push_protocol VARCHAR(50) NOT NULL DEFAULT 'ADMS',
  status VARCHAR(20) NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline', 'disabled')),
  last_heartbeat TIMESTAMPTZ NULL,
  heartbeat_interval_sec INTEGER NOT NULL DEFAULT 60,
  push_version VARCHAR(50) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_biometric_devices_sn ON biometric_devices (serial_number);

-- 3. Raw Attendance / Punch Logs (Directly posted by SenseFace 3A via /iclock/cdata)
CREATE TABLE IF NOT EXISTS attendance_logs (
  id BIGSERIAL PRIMARY KEY,
  device_sn VARCHAR(100) NOT NULL,
  biometric_pin VARCHAR(50) NOT NULL,
  user_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  punch_time TIMESTAMPTZ NOT NULL,
  punch_type VARCHAR(20) NOT NULL DEFAULT 'Check-In' CHECK (punch_type IN ('Check-In', 'Check-Out', 'Break-Out', 'Break-In', 'Overtime-In', 'Overtime-Out', 'Access-Granted', 'Other')),
  verify_mode VARCHAR(30) NOT NULL DEFAULT 'Face' CHECK (verify_mode IN ('Face', 'Fingerprint', 'Card', 'Password', 'Other')),
  work_code VARCHAR(20) NULL,
  temperature NUMERIC(4, 1) NULL,
  mask_status SMALLINT NULL DEFAULT 0,
  raw_payload TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Prevent exact duplicate raw logs from being inserted repeatedly
  CONSTRAINT uq_device_pin_time UNIQUE (device_sn, biometric_pin, punch_time)
);

CREATE INDEX IF NOT EXISTS idx_attendance_logs_punch_time ON attendance_logs (punch_time);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_user_date ON attendance_logs (user_id, ((punch_time AT TIME ZONE 'Asia/Dhaka')::date));
CREATE INDEX IF NOT EXISTS idx_attendance_logs_pin ON attendance_logs (biometric_pin);

-- 4. Daily Attendance Summary (Aggregated per employee per day for fast reporting & payroll)
CREATE TABLE IF NOT EXISTS attendance_daily_summary (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  first_in TIMESTAMPTZ NULL,
  last_out TIMESTAMPTZ NULL,
  total_punches INTEGER NOT NULL DEFAULT 0,
  work_minutes INTEGER NOT NULL DEFAULT 0,
  late_minutes INTEGER NOT NULL DEFAULT 0,
  early_exit_minutes INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'Present' CHECK (status IN ('Present', 'Late', 'Half-Day', 'Absent', 'Leave', 'Holiday', 'Weekend')),
  leave_request_id INTEGER NULL REFERENCES leave_requests(id) ON DELETE SET NULL,
  notes TEXT NULL,
  is_manually_adjusted BOOLEAN NOT NULL DEFAULT FALSE,
  adjusted_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_attendance_date UNIQUE (user_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_att_summary_date ON attendance_daily_summary (attendance_date);
CREATE INDEX IF NOT EXISTS idx_att_summary_user_date ON attendance_daily_summary (user_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_att_summary_status ON attendance_daily_summary (status);

-- 5. Office Working Shifts & Attendance Policy Configuration
CREATE TABLE IF NOT EXISTS attendance_settings (
  id SERIAL PRIMARY KEY,
  setting_key VARCHAR(100) NOT NULL UNIQUE,
  setting_value VARCHAR(255) NOT NULL,
  description TEXT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed initial standard office shifts/timings (Asia/Dhaka)
INSERT INTO attendance_settings (setting_key, setting_value, description)
VALUES 
  ('office_start_time', '09:00:00', 'Standard morning office starting time'),
  ('grace_period_minutes', '15', 'Buffer minutes before marked as Late (e.g. up to 9:15 is Present)'),
  ('half_day_threshold_minutes', '120', 'Minutes of late after which considered Half-Day'),
  ('office_end_time', '18:00:00', 'Standard evening office closing time'),
  ('auto_absent_cutoff_time', '14:00:00', 'If no punch by this time and no leave, mark as Absent'),
  ('weekend_days', '5', 'Weekend day index (5 = Friday)')
ON CONFLICT (setting_key) DO NOTHING;

-- 6. Outgoing Device Commands Queue (For remote door unlock, user sync, reboot)
CREATE TABLE IF NOT EXISTS biometric_device_commands (
  id BIGSERIAL PRIMARY KEY,
  device_sn VARCHAR(100) NOT NULL,
  command_type VARCHAR(50) NOT NULL CHECK (command_type IN ('UNLOCK_DOOR', 'INFO', 'REBOOT', 'CHECK', 'SET_USER', 'DEL_USER', 'CLEAR_LOGS')),
  command_payload TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'success', 'failed')),
  retries INTEGER NOT NULL DEFAULT 0,
  executed_at TIMESTAMPTZ NULL,
  response_text TEXT NULL,
  created_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_device_cmd_sn_status ON biometric_device_commands (device_sn, status);

-- 7. Register "উপস্থিতি ও ডোর এক্সেস" in sidebar_menus (HR & Leave category)
INSERT INTO sidebar_menus (menu_name, link, icon, permission_column, category, sort_order, parent_id, is_visible)
SELECT 'উপস্থিতি ও ডোর এক্সেস', '/attendance', 'fas fa-fingerprint', 'p_manage_leaves', 'HR & Leave', 16, NULL, 1
WHERE NOT EXISTS (SELECT 1 FROM sidebar_menus WHERE link = '/attendance');
