-- Jam3iyati core schema
-- All monetary amounts are stored as BIGINT in minor units (1 LYD = 1000 dirham)
-- to guarantee exact fixed-precision arithmetic.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ───────────────────────── Users & sessions ─────────────────────────
CREATE TABLE users (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name        TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 3 AND 120),
  phone            TEXT NOT NULL UNIQUE CHECK (phone ~ '^\+?[0-9]{8,15}$'),
  email            TEXT UNIQUE,
  password_hash    TEXT NOT NULL,
  is_super_admin   BOOLEAN NOT NULL DEFAULT FALSE,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  phone_verified_at TIMESTAMPTZ,
  failed_logins    INT NOT NULL DEFAULT 0,
  locked_until     TIMESTAMPTZ,
  locale           TEXT NOT NULL DEFAULT 'ar',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  ip           TEXT,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE verification_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('verify_phone','reset_password')),
  code_hash   TEXT NOT NULL,
  attempts    INT NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX verification_codes_user_idx ON verification_codes(user_id, purpose);

-- Outbound messages (SMS/e-mail) are queued here. No provider is assumed;
-- a configured worker may deliver them. In development they are only logged.
CREATE TABLE message_outbox (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel     TEXT NOT NULL CHECK (channel IN ('sms','email')),
  recipient   TEXT NOT NULL,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','no_provider')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ
);

-- ───────────────────────── Associations ─────────────────────────
CREATE TABLE associations (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 TEXT NOT NULL CHECK (char_length(name) BETWEEN 3 AND 120),
  description          TEXT,
  contribution_minor   BIGINT NOT NULL CHECK (contribution_minor > 0),
  currency             TEXT NOT NULL DEFAULT 'LYD' CHECK (currency ~ '^[A-Z]{3}$'),
  slots_count          INT NOT NULL CHECK (slots_count BETWEEN 2 AND 120),
  start_date           DATE NOT NULL,
  due_day              INT NOT NULL CHECK (due_day BETWEEN 1 AND 28),
  duration_months      INT NOT NULL CHECK (duration_months >= 2),
  draw_method          TEXT NOT NULL CHECK (draw_method IN ('full','monthly')),
  capacity             INT NOT NULL CHECK (capacity >= 2),
  voting_policy        JSONB NOT NULL,
  partial_payout_policy JSONB NOT NULL,
  status               TEXT NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft','registration_open','registration_closed','active','suspended','completed','archived')),
  invite_code          TEXT NOT NULL UNIQUE,
  roster_locked_at     TIMESTAMPTZ,
  notes                TEXT,
  created_by           UUID NOT NULL REFERENCES users(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (duration_months = slots_count)
);

CREATE TABLE memberships (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id  UUID NOT NULL REFERENCES associations(id) ON DELETE RESTRICT,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role            TEXT NOT NULL CHECK (role IN ('admin','member')),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  slots           INT NOT NULL DEFAULT 1 CHECK (slots BETWEEN 0 AND 10),
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (association_id, user_id)
);
CREATE INDEX memberships_user_idx ON memberships(user_id);
-- exactly one active administrator per association
CREATE UNIQUE INDEX memberships_one_admin ON memberships(association_id) WHERE role = 'admin' AND status = 'active';

CREATE TABLE membership_applications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id  UUID NOT NULL REFERENCES associations(id),
  user_id         UUID NOT NULL REFERENCES users(id),
  message         TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decision_note   TEXT,
  decided_by      UUID REFERENCES users(id),
  decided_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX applications_one_pending ON membership_applications(association_id, user_id) WHERE status = 'pending';

CREATE TABLE participation_slots (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id  UUID NOT NULL REFERENCES associations(id),
  membership_id   UUID NOT NULL REFERENCES memberships(id),
  user_id         UUID NOT NULL REFERENCES users(id),
  slot_no         INT NOT NULL,
  UNIQUE (association_id, slot_no),
  UNIQUE (id, association_id)
);

CREATE TABLE rounds (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id     UUID NOT NULL REFERENCES associations(id),
  round_no           INT NOT NULL CHECK (round_no >= 1),
  due_date           DATE NOT NULL,
  recipient_slot_id  UUID REFERENCES participation_slots(id),
  expected_payout_minor BIGINT NOT NULL CHECK (expected_payout_minor > 0),
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','partially_paid_out','settled')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (association_id, round_no),
  UNIQUE (id, association_id)
);
-- A slot can be the recipient of only one round. Deferrable so swaps can be applied atomically.
ALTER TABLE rounds ADD CONSTRAINT rounds_unique_recipient UNIQUE (association_id, recipient_slot_id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE contributions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id     UUID NOT NULL REFERENCES associations(id),
  round_id           UUID NOT NULL REFERENCES rounds(id),
  slot_id            UUID NOT NULL REFERENCES participation_slots(id),
  user_id            UUID NOT NULL REFERENCES users(id),
  amount_due_minor   BIGINT NOT NULL CHECK (amount_due_minor > 0),
  amount_paid_minor  BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid_minor >= 0),
  due_date           DATE NOT NULL,
  status             TEXT NOT NULL DEFAULT 'unpaid'
                     CHECK (status IN ('unpaid','payment_submitted','under_review','partially_paid','fully_paid','overdue','disputed')),
  admin_note         TEXT,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (round_id, slot_id),
  CHECK (amount_paid_minor <= amount_due_minor)
);
CREATE INDEX contributions_user_idx ON contributions(user_id, association_id);
CREATE INDEX contributions_round_idx ON contributions(round_id);

CREATE TABLE payment_submissions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id   UUID NOT NULL REFERENCES associations(id),
  contribution_id  UUID NOT NULL REFERENCES contributions(id),
  user_id          UUID NOT NULL REFERENCES users(id),
  amount_minor     BIGINT NOT NULL CHECK (amount_minor > 0),
  payment_date     DATE NOT NULL,
  bank_name        TEXT,
  transfer_ref     TEXT,
  method           TEXT NOT NULL CHECK (method IN ('bank_transfer','bank_deposit','cash','card','other')),
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'submitted'
                   CHECK (status IN ('submitted','under_review','approved','rejected','clarification_requested')),
  review_note      TEXT,
  reviewed_by      UUID REFERENCES users(id),
  reviewed_at      TIMESTAMPTZ,
  idempotency_key  TEXT UNIQUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX payment_submissions_assoc_idx ON payment_submissions(association_id, status);

CREATE TABLE payment_evidence (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id   UUID NOT NULL REFERENCES payment_submissions(id),
  association_id  UUID NOT NULL REFERENCES associations(id),
  storage_key     TEXT NOT NULL UNIQUE,
  mime_type       TEXT NOT NULL,
  size_bytes      INT NOT NULL,
  sha256          TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Double-entry style financial ledger for association funds (append-only).
CREATE TABLE financial_ledger (
  id              BIGSERIAL PRIMARY KEY,
  association_id  UUID NOT NULL REFERENCES associations(id),
  round_id        UUID REFERENCES rounds(id),
  entry_type      TEXT NOT NULL CHECK (entry_type IN ('contribution_received','payout_disbursed','adjustment')),
  amount_minor    BIGINT NOT NULL,
  source_table    TEXT NOT NULL,
  source_id       UUID NOT NULL,
  created_by      UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- one ledger posting per source record: makes duplicate approvals impossible
  UNIQUE (entry_type, source_table, source_id)
);
CREATE INDEX ledger_round_idx ON financial_ledger(round_id);

-- ───────────────────────── Draws ─────────────────────────
CREATE TABLE draw_sessions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id       UUID NOT NULL REFERENCES associations(id),
  draw_type            TEXT NOT NULL CHECK (draw_type IN ('full','monthly')),
  round_no             INT,
  status               TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','completed','cancelled')),
  scheduled_at         TIMESTAMPTZ,
  countdown_seconds    INT NOT NULL DEFAULT 10 CHECK (countdown_seconds BETWEEN 3 AND 120),
  reveal_interval_ms   INT NOT NULL DEFAULT 2500 CHECK (reveal_interval_ms BETWEEN 500 AND 15000),
  participant_snapshot JSONB,
  snapshot_hash        TEXT,
  seed_hex             TEXT,
  verification_ref     TEXT,
  started_by           UUID REFERENCES users(id),
  executed_at          TIMESTAMPTZ,
  reveal_starts_at     TIMESTAMPTZ,
  completed_at         TIMESTAMPTZ,
  idempotency_key      TEXT UNIQUE,
  created_by           UUID NOT NULL REFERENCES users(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((draw_type = 'monthly') = (round_no IS NOT NULL))
);
-- Only one non-cancelled full draw per association, and one per monthly round.
CREATE UNIQUE INDEX draw_one_full ON draw_sessions(association_id) WHERE draw_type = 'full' AND status <> 'cancelled';
CREATE UNIQUE INDEX draw_one_per_round ON draw_sessions(association_id, round_no) WHERE draw_type = 'monthly' AND status <> 'cancelled';

CREATE TABLE draw_results (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      UUID NOT NULL REFERENCES draw_sessions(id),
  association_id  UUID NOT NULL REFERENCES associations(id),
  slot_id         UUID NOT NULL REFERENCES participation_slots(id),
  round_no        INT NOT NULL,
  reveal_order    INT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, slot_id),
  UNIQUE (session_id, round_no),
  -- original results are permanent: a slot / round can be drawn once per association
  UNIQUE (association_id, slot_id),
  UNIQUE (association_id, round_no)
);

-- ───────────────────────── Voting & swaps ─────────────────────────
CREATE TABLE voting_sessions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id   UUID NOT NULL REFERENCES associations(id),
  subject_type     TEXT NOT NULL CHECK (subject_type IN ('swap','general')),
  subject_id       UUID,
  title            TEXT NOT NULL,
  description      TEXT,
  opens_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  closes_at        TIMESTAMPTZ NOT NULL,
  quorum_pct       INT NOT NULL CHECK (quorum_pct BETWEEN 1 AND 100),
  approval_pct     INT NOT NULL CHECK (approval_pct BETWEEN 1 AND 100),
  allow_abstain    BOOLEAN NOT NULL DEFAULT TRUE,
  eligible_user_ids UUID[] NOT NULL,
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  result           TEXT CHECK (result IN ('approved','rejected','no_quorum')),
  tally            JSONB,
  created_by       UUID NOT NULL REFERENCES users(id),
  closed_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (closes_at > opens_at)
);

CREATE TABLE votes (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voting_session_id  UUID NOT NULL REFERENCES voting_sessions(id),
  user_id            UUID NOT NULL REFERENCES users(id),
  choice             TEXT NOT NULL CHECK (choice IN ('approve','reject','abstain')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (voting_session_id, user_id)
);

CREATE TABLE swap_requests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id      UUID NOT NULL REFERENCES associations(id),
  requester_user_id   UUID NOT NULL REFERENCES users(id),
  requester_slot_id   UUID NOT NULL REFERENCES participation_slots(id),
  target_user_id      UUID NOT NULL REFERENCES users(id),
  target_slot_id      UUID NOT NULL REFERENCES participation_slots(id),
  requester_round_no  INT NOT NULL,
  target_round_no     INT NOT NULL,
  reason              TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'pending_consent'
                      CHECK (status IN ('pending_consent','pending_admin','voting','applied','rejected','cancelled')),
  target_consent_at   TIMESTAMPTZ,
  admin_reviewed_by   UUID REFERENCES users(id),
  admin_reviewed_at   TIMESTAMPTZ,
  voting_session_id   UUID REFERENCES voting_sessions(id),
  rejection_reason    TEXT,
  applied_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (requester_slot_id <> target_slot_id)
);

-- Effective schedule history: every change to a round's recipient is recorded.
CREATE TABLE schedule_changes (
  id               BIGSERIAL PRIMARY KEY,
  association_id   UUID NOT NULL REFERENCES associations(id),
  round_id         UUID NOT NULL REFERENCES rounds(id),
  old_slot_id      UUID REFERENCES participation_slots(id),
  new_slot_id      UUID NOT NULL REFERENCES participation_slots(id),
  reason           TEXT NOT NULL CHECK (reason IN ('draw','swap')),
  source_id        UUID NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ───────────────────────── Payouts ─────────────────────────
CREATE TABLE payout_proposals (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id     UUID NOT NULL REFERENCES associations(id),
  round_id           UUID NOT NULL REFERENCES rounds(id),
  recipient_user_id  UUID NOT NULL REFERENCES users(id),
  kind               TEXT NOT NULL CHECK (kind IN ('full','partial','settlement')),
  expected_minor     BIGINT NOT NULL,
  proposed_minor     BIGINT NOT NULL CHECK (proposed_minor > 0),
  note               TEXT,
  status             TEXT NOT NULL DEFAULT 'pending_recipient'
                     CHECK (status IN ('pending_recipient','accepted','rejected','disbursed','cancelled')),
  recipient_decided_at TIMESTAMPTZ,
  recipient_note     TEXT,
  created_by         UUID NOT NULL REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- only one open proposal per round at a time
CREATE UNIQUE INDEX payout_one_open ON payout_proposals(round_id) WHERE status IN ('pending_recipient','accepted');

CREATE TABLE disbursements (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id     UUID NOT NULL REFERENCES associations(id),
  round_id           UUID NOT NULL REFERENCES rounds(id),
  proposal_id        UUID NOT NULL UNIQUE REFERENCES payout_proposals(id),
  recipient_user_id  UUID NOT NULL REFERENCES users(id),
  amount_minor       BIGINT NOT NULL CHECK (amount_minor > 0),
  method             TEXT NOT NULL,
  reference          TEXT,
  disbursed_at       TIMESTAMPTZ NOT NULL,
  recorded_by        UUID NOT NULL REFERENCES users(id),
  status             TEXT NOT NULL DEFAULT 'awaiting_confirmation'
                     CHECK (status IN ('awaiting_confirmation','confirmed','partially_confirmed','disputed')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE receipt_confirmations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  disbursement_id     UUID NOT NULL UNIQUE REFERENCES disbursements(id),
  association_id      UUID NOT NULL REFERENCES associations(id),
  recipient_user_id   UUID NOT NULL REFERENCES users(id),
  amount_received_minor BIGINT NOT NULL CHECK (amount_received_minor >= 0),
  is_dispute          BOOLEAN NOT NULL DEFAULT FALSE,
  note                TEXT,
  evidence_key        TEXT,
  evidence_mime       TEXT,
  confirmed_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ───────────────────────── Notifications ─────────────────────────
CREATE TABLE notifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  association_id  UUID REFERENCES associations(id),
  type            TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  link            TEXT,
  read_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id, created_at DESC);

CREATE TABLE push_subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE announcements (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id  UUID NOT NULL REFERENCES associations(id),
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  created_by      UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ───────────────────────── Platform ─────────────────────────
CREATE TABLE platform_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_by  UUID REFERENCES users(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id              BIGSERIAL PRIMARY KEY,
  actor_user_id   UUID REFERENCES users(id),
  association_id  UUID REFERENCES associations(id),
  action          TEXT NOT NULL,
  entity_type     TEXT NOT NULL,
  entity_id       TEXT,
  data            JSONB,
  ip              TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_assoc_idx ON audit_logs(association_id, created_at DESC);

-- Append-only protection for audit logs and the financial ledger.
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE ON financial_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER draw_results_append_only BEFORE UPDATE OR DELETE ON draw_results
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER votes_append_only BEFORE UPDATE OR DELETE ON votes
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
