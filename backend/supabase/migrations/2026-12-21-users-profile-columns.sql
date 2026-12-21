-- Phase 3 prerequisite: add profile columns stored in master_data.users
-- so the users table can serve as the single authority for user profiles.
ALTER TABLE users ADD COLUMN IF NOT EXISTS lang TEXT DEFAULT 'en';
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_url TEXT;
