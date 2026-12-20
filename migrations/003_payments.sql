-- F03: decisões do gateway simulado, persistidas para o worker processar (sobrevive a reinício).
CREATE TABLE payment_attempts (
  id           bigserial PRIMARY KEY,
  ticket_id    text NOT NULL UNIQUE REFERENCES tickets(id),
  approve      boolean NOT NULL,
  respond_at   timestamptz NOT NULL,
  processed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payment_attempts_pending_idx ON payment_attempts (respond_at) WHERE processed_at IS NULL;
