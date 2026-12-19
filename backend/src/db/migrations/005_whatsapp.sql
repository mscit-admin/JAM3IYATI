-- WhatsApp Business invitations sent by the platform, with delivery status from Meta webhooks.
CREATE TABLE whatsapp_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id  UUID NOT NULL REFERENCES associations(id),
  to_phone        TEXT NOT NULL CHECK (to_phone ~ '^[0-9]{9,15}$'),
  kind            TEXT NOT NULL DEFAULT 'invite' CHECK (kind IN ('invite')),
  wa_message_id   TEXT UNIQUE,
  status          TEXT NOT NULL CHECK (status IN ('accepted','sent','delivered','read','failed')),
  error           TEXT,
  sent_by         UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX whatsapp_messages_assoc_idx ON whatsapp_messages(association_id, created_at DESC);
