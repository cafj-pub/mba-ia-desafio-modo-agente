-- F02: eventos e ingressos (tickets é criada aqui; F02 só lê, F03+ escrevem)
CREATE TABLE events (
  id           text PRIMARY KEY,
  organizer_id text NOT NULL REFERENCES users(id),
  name         text NOT NULL CHECK (btrim(name) <> ''),
  venue        text NOT NULL CHECK (btrim(venue) <> ''),
  starts_at    timestamptz NOT NULL,
  capacity     integer NOT NULL CHECK (capacity >= 1),
  price_cents  integer NOT NULL CHECK (price_cents > 0),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  cancelled_at timestamptz
);

CREATE INDEX events_organizer_id_idx ON events (organizer_id);
CREATE INDEX events_status_starts_at_idx ON events (status, starts_at);

CREATE TABLE tickets (
  id            text PRIMARY KEY,
  event_id      text NOT NULL REFERENCES events(id),
  code          text NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  user_id       text REFERENCES users(id),
  buyer_email   text NOT NULL,
  channel       text NOT NULL CHECK (channel IN ('web', 'partner')),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  price_cents   integer NOT NULL CHECK (price_cents > 0),
  checked_in_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tickets_event_id_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_user_id_idx ON tickets (user_id);
