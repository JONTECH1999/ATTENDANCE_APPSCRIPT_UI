CREATE TABLE IF NOT EXISTS documents (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  PRIMARY KEY (collection, id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS documents_collection_idx
  ON documents (collection);

CREATE TABLE IF NOT EXISTS upload_tokens (
  token_hash TEXT PRIMARY KEY,
  bucket TEXT NOT NULL,
  object_path TEXT NOT NULL,
  content_type TEXT NOT NULL,
  expires_at TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS upload_tokens_expiry_idx
  ON upload_tokens (expires_at);

