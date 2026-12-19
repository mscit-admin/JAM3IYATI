-- Link queued messages to their user and verification code so the platform admin can see which codes
-- are still valid and hand them over when no SMS provider is configured.
ALTER TABLE message_outbox ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE message_outbox ADD COLUMN verification_code_id UUID REFERENCES verification_codes(id) ON DELETE CASCADE;
CREATE INDEX message_outbox_code_idx ON message_outbox(verification_code_id);
