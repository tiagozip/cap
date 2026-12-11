CREATE TABLE IF NOT EXISTS instances (
  id TEXT PRIMARY KEY,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  version TEXT NOT NULL,
  info INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS instances_last_seen ON instances (last_seen);
CREATE TABLE IF NOT EXISTS errors (
  od TEXT NOT NULL,
  version TEXT NOT NULL,
  runtime TEXT NOT NULL,
  name TEXT NOT NULL,
  code TEXT,
  place TEXT,
  message TEXT NOT NULL,
  frames TEXT NOT NULL,
  count INTEGER NOT NULL,
  instances INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (od, version)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS errors_last_seen ON errors (last_seen);
CREATE TABLE IF NOT EXISTS error_instances (
  od TEXT NOT NULL,
  version TEXT NOT NULL,
  instance TEXT NOT NULL,
  PRIMARY KEY (od, version, instance)
) WITHOUT ROWID;
