-- Subscription plans (packages) that set per-user limits, assigned by the platform admin after payment.
CREATE TABLE plans (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                       TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]{2,30}$'),
  name_ar                    TEXT NOT NULL CHECK (char_length(name_ar) BETWEEN 2 AND 60),
  description                TEXT,
  max_open_associations      INT CHECK (max_open_associations IS NULL OR max_open_associations >= 0),   -- NULL = unlimited
  max_slots_per_association  INT CHECK (max_slots_per_association IS NULL OR max_slots_per_association >= 2),
  whatsapp_invites_per_month INT CHECK (whatsapp_invites_per_month IS NULL OR whatsapp_invites_per_month >= 0),
  live_video                 BOOLEAN NOT NULL DEFAULT FALSE,
  price_minor                BIGINT CHECK (price_minor IS NULL OR price_minor >= 0),                      -- NULL = by agreement
  period                     TEXT NOT NULL CHECK (period IN ('month','year','lifetime')),
  is_default                 BOOLEAN NOT NULL DEFAULT FALSE,
  is_active                  BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order                 INT NOT NULL DEFAULT 0,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Exactly one default (free) plan.
CREATE UNIQUE INDEX plans_one_default ON plans(is_default) WHERE is_default;

-- Payments for plans are recorded manually (no card processing), append-only.
CREATE TABLE plan_payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id),
  plan_id       UUID NOT NULL REFERENCES plans(id),
  amount_minor  BIGINT NOT NULL CHECK (amount_minor >= 0),
  paid_on       DATE NOT NULL,
  method        TEXT NOT NULL CHECK (method IN ('cash','bank_deposit','bank_transfer','visa','other')),
  reference     TEXT,
  notes         TEXT,
  recorded_by   UUID NOT NULL REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER plan_payments_append_only BEFORE UPDATE OR DELETE ON plan_payments
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TABLE subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id),
  plan_id     UUID NOT NULL REFERENCES plans(id),
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ,                      -- NULL = no expiry
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','cancelled')),
  payment_id  UUID REFERENCES plan_payments(id),
  notes       TEXT,
  created_by  UUID NOT NULL REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
-- At most one active subscription per user.
CREATE UNIQUE INDEX subscriptions_one_active ON subscriptions(user_id) WHERE status = 'active';

-- Default plans (limits and prices are editable by the platform admin).
INSERT INTO plans(code, name_ar, description, max_open_associations, max_slots_per_association, whatsapp_invites_per_month, live_video, price_minor, period, is_default, sort_order) VALUES
 ('free',       'مجانية',    'للبدء: حتى 3 جمعيات مفتوحة',                         3,    12,   0,    FALSE, 0,      'lifetime', TRUE,  1),
 ('basic',      'أساسية',    'لمن يدير عدة جمعيات',                                5,    24,   100,  FALSE, 50000,  'month',    FALSE, 2),
 ('pro',        'احترافية',  'للمدراء النشطين مع البث المرئي للقرعة',               20,   60,   500,  TRUE,  150000, 'month',    FALSE, 3),
 ('enterprise', 'مؤسسات',    'للمؤسسات والجمعيات الكبيرة — بلا حدود، السعر حسب الاتفاق', NULL, NULL, NULL, TRUE,  NULL,   'year',     FALSE, 4);
