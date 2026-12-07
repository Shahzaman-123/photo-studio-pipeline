ALTER TABLE events ADD COLUMN cnic TEXT;
ALTER TABLE events ADD COLUMN event_time TEXT;
ALTER TABLE events ADD COLUMN gcal_event_id TEXT;
ALTER TABLE events ADD COLUMN didit_status TEXT NOT NULL DEFAULT 'unverified';
ALTER TABLE events ADD COLUMN didit_session_id TEXT;
ALTER TABLE events ADD COLUMN didit_session_url TEXT;
