-- Exact JSON text of the participant snapshot, so third parties can recompute snapshot_hash
-- (JSONB normalises key order and whitespace, which would change the hash).
ALTER TABLE draw_sessions ADD COLUMN snapshot_text TEXT;
