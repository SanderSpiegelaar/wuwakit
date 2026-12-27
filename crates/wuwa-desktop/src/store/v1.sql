CREATE TABLE items (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    record TEXT NOT NULL,
    screen_times TEXT NOT NULL,
    PRIMARY KEY (kind, id)
) STRICT;

CREATE TABLE outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    write_id BLOB NOT NULL,
    change_json TEXT NOT NULL,
    batch_id TEXT
) STRICT;

CREATE TABLE rejected_changes (
    seq INTEGER PRIMARY KEY,
    write_id BLOB NOT NULL,
    change_json TEXT NOT NULL,
    reason TEXT NOT NULL
) STRICT;

CREATE TABLE pending_matches (
    id TEXT PRIMARY KEY,
    observation TEXT NOT NULL,
    candidate_ids TEXT NOT NULL,
    screen_times TEXT NOT NULL
) STRICT;

CREATE TABLE pulls (
    pull_hash TEXT PRIMARY KEY,
    card_pool_type INTEGER NOT NULL,
    pulled_at INTEGER NOT NULL,
    time_ordinal INTEGER NOT NULL,
    record TEXT NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX pulls_by_pool ON pulls(card_pool_type, pulled_at, time_ordinal);

CREATE TABLE coverage (
    card_pool_type INTEGER PRIMARY KEY,
    record TEXT NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    paired INTEGER NOT NULL DEFAULT 0,
    active_version TEXT,
    previous_version TEXT,
    account_hash BLOB CHECK (length(account_hash) = 32)
) STRICT;
INSERT INTO settings (singleton) VALUES (1);
PRAGMA user_version = 1;
