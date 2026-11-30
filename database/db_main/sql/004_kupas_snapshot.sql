-- Validated KU-PAS export for a database that has no imported registration catalog yet.
CREATE TABLE IF NOT EXISTS catalog.kupas_snapshot (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    catalog jsonb NOT NULL,
    ge jsonb NOT NULL,
    master_names jsonb NOT NULL
);
REVOKE ALL ON catalog.kupas_snapshot FROM PUBLIC;
