-- Advertising module. Completely separate from association funds:
-- no foreign key or ledger shares rows with the association tables.

CREATE TABLE advertisers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),
  contact_person  TEXT,
  phone           TEXT,
  email           TEXT,
  address         TEXT,
  logo_key        TEXT,
  logo_mime       TEXT,
  notes           TEXT,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ad_banner_sizes (
  code        TEXT PRIMARY KEY,
  label_ar    TEXT NOT NULL,
  width       INT NOT NULL CHECK (width BETWEEN 50 AND 4000),
  height      INT NOT NULL CHECK (height BETWEEN 50 AND 4000),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE ad_placements (
  code         TEXT PRIMARY KEY,
  label_ar     TEXT NOT NULL,
  description  TEXT,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE ad_rate_cards (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  placement_code  TEXT NOT NULL REFERENCES ad_placements(code),
  size_code       TEXT NOT NULL REFERENCES ad_banner_sizes(code),
  pricing_unit    TEXT NOT NULL CHECK (pricing_unit IN ('hour','day','month','year')),
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (placement_code, size_code, pricing_unit)
);

CREATE TABLE advertisements (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_id        UUID NOT NULL REFERENCES advertisers(id),
  title                TEXT NOT NULL,
  description          TEXT,
  banner_key           TEXT,
  banner_mime          TEXT,
  destination_url      TEXT CHECK (destination_url IS NULL OR destination_url ~ '^https://'),
  placement_code       TEXT NOT NULL REFERENCES ad_placements(code),
  size_code            TEXT NOT NULL,
  width                INT NOT NULL CHECK (width BETWEEN 50 AND 4000),
  height               INT NOT NULL CHECK (height BETWEEN 50 AND 4000),
  starts_at            TIMESTAMPTZ NOT NULL,
  ends_at              TIMESTAMPTZ NOT NULL,
  pricing_unit         TEXT NOT NULL CHECK (pricing_unit IN ('hour','day','month','year')),
  partial_policy       TEXT NOT NULL DEFAULT 'round_up' CHECK (partial_policy IN ('round_up','prorate')),
  unit_price_minor     BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  -- billable quantity in thousandths of a unit (exact; 1500 = 1.5 units)
  billable_qty_milli   BIGINT NOT NULL CHECK (billable_qty_milli > 0),
  gross_minor          BIGINT NOT NULL CHECK (gross_minor >= 0),
  discount_minor       BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  charges_minor        BIGINT NOT NULL DEFAULT 0 CHECK (charges_minor >= 0),
  total_minor          BIGINT NOT NULL CHECK (total_minor >= 0),
  publication_status   TEXT NOT NULL DEFAULT 'draft'
                       CHECK (publication_status IN ('draft','scheduled','active','paused','expired','cancelled')),
  contract_approved_at TIMESTAMPTZ,
  contract_approved_by UUID REFERENCES users(id),
  notes                TEXT,
  created_by           UUID NOT NULL REFERENCES users(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (discount_minor <= gross_minor + charges_minor)
);
CREATE INDEX ads_serving_idx ON advertisements(placement_code, publication_status, starts_at, ends_at);

-- Frozen contract terms. Once approved, rates never change; changes are amendments.
CREATE TABLE ad_contracts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  advertisement_id    UUID NOT NULL REFERENCES advertisements(id),
  version             INT NOT NULL,
  starts_at           TIMESTAMPTZ NOT NULL,
  ends_at             TIMESTAMPTZ NOT NULL,
  pricing_unit        TEXT NOT NULL,
  unit_price_minor    BIGINT NOT NULL,
  billable_qty_milli  BIGINT NOT NULL,
  gross_minor         BIGINT NOT NULL,
  discount_minor      BIGINT NOT NULL,
  charges_minor       BIGINT NOT NULL,
  total_minor         BIGINT NOT NULL,
  reason              TEXT,
  approved_by         UUID NOT NULL REFERENCES users(id),
  approved_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertisement_id, version)
);
CREATE TRIGGER ad_contracts_append_only BEFORE UPDATE OR DELETE ON ad_contracts
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE SEQUENCE ad_invoice_seq START 1;

CREATE TABLE ad_invoices (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no        TEXT NOT NULL UNIQUE,
  advertiser_id     UUID NOT NULL REFERENCES advertisers(id),
  advertisement_id  UUID NOT NULL REFERENCES advertisements(id),
  contract_id       UUID NOT NULL REFERENCES ad_contracts(id),
  invoice_date      DATE NOT NULL,
  due_date          DATE NOT NULL,
  period_from       TIMESTAMPTZ NOT NULL,
  period_to         TIMESTAMPTZ NOT NULL,
  width             INT NOT NULL,
  height            INT NOT NULL,
  pricing_unit      TEXT NOT NULL,
  billable_qty_milli BIGINT NOT NULL,
  unit_price_minor  BIGINT NOT NULL,
  gross_minor       BIGINT NOT NULL,
  discount_minor    BIGINT NOT NULL,
  charges_minor     BIGINT NOT NULL,
  total_minor       BIGINT NOT NULL CHECK (total_minor >= 0),
  collected_minor   BIGINT NOT NULL DEFAULT 0 CHECK (collected_minor >= 0),
  status            TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','partially_paid','fully_paid','overdue','void')),
  notes             TEXT,
  created_by        UUID NOT NULL REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (collected_minor <= total_minor)
);
CREATE UNIQUE INDEX ad_invoice_one_per_contract ON ad_invoices(contract_id) WHERE status <> 'void';

CREATE TABLE ad_collections (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id      UUID NOT NULL REFERENCES ad_invoices(id),
  amount_minor    BIGINT NOT NULL CHECK (amount_minor > 0),
  collected_on    DATE NOT NULL,
  method          TEXT NOT NULL CHECK (method IN ('cash','bank_deposit','bank_transfer','visa','other')),
  reference       TEXT,
  collected_by    TEXT NOT NULL,
  notes           TEXT,
  recorded_by     UUID NOT NULL REFERENCES users(id),
  idempotency_key TEXT UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER ad_collections_append_only BEFORE UPDATE OR DELETE ON ad_collections
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Privacy-preserving analytics: only aggregate daily counters, no user identifiers.
CREATE TABLE ad_daily_stats (
  advertisement_id  UUID NOT NULL REFERENCES advertisements(id),
  day               DATE NOT NULL,
  impressions       BIGINT NOT NULL DEFAULT 0,
  clicks            BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (advertisement_id, day)
);

INSERT INTO ad_banner_sizes(code,label_ar,width,height) VALUES
 ('horizontal','أفقي',1200,400),
 ('square','مربع',600,600),
 ('small','شريط صغير',800,200),
 ('vertical','عمودي',600,800);

INSERT INTO ad_placements(code,label_ar,description) VALUES
 ('home_top','أعلى الصفحة الرئيسية','يظهر أعلى قائمة جمعياتي'),
 ('association_footer','أسفل صفحة الجمعية','يظهر أسفل لوحة الجمعية بعيداً عن الإجراءات المالية'),
 ('notifications','صفحة الإشعارات','يظهر بين الإشعارات');
