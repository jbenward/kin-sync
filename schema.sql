CREATE TABLE IF NOT EXISTS items (
  box TEXT NOT NULL,        -- hex lookup token derived from the sync key (not the key)
  id TEXT NOT NULL,         -- client-chosen id
  kind TEXT NOT NULL,       -- app name, e.g. "secrets"
  blob TEXT NOT NULL,       -- AES-GCM ciphertext, base64; server cannot read it
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  PRIMARY KEY (box, id)
);
CREATE INDEX IF NOT EXISTS items_exp ON items(expires);
-- usage counts: salted hashes only, one row per day per box/kin
CREATE TABLE IF NOT EXISTS seen (
  day TEXT NOT NULL, app TEXT NOT NULL, who TEXT NOT NULL, kin TEXT NOT NULL,
  PRIMARY KEY (day, app, who, kin)
);
-- traffic by hour: totals only, no person or Kin. src = "user" (started by hand) or "auto" (scheduled)
CREATE TABLE IF NOT EXISTS hourly (hour TEXT NOT NULL, app TEXT NOT NULL, src TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (hour, app, src));
-- new vs returning, app versions, failed syncs (hashed people, totals only)
CREATE TABLE IF NOT EXISTS people (who TEXT PRIMARY KEY, first TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS verseen (day TEXT NOT NULL, app TEXT NOT NULL, ver TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (day, app, ver, who));
CREATE TABLE IF NOT EXISTS errs (hour TEXT NOT NULL, app TEXT NOT NULL, code TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (hour, app, code));
