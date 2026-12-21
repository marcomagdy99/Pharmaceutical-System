-- Phase 4 prerequisite: add integer version column to company_settings for optimistic concurrency.
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
