CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','skipped')),
  content TEXT NOT NULL CHECK(json_valid(content)),
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed TEXT
);
CREATE UNIQUE INDEX one_approved_version ON entries(story_id, version) WHERE status='approved';
CREATE INDEX inbox ON entries(status, created);
