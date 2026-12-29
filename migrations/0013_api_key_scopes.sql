-- Add scopes and soft-revoke support for API keys
ALTER TABLE api_keys ADD COLUMN scopes TEXT NOT NULL DEFAULT 'image:upload,image:read,image:delete';
ALTER TABLE api_keys ADD COLUMN revoked_at TEXT;

-- Backfill existing active keys with default scopes (upload/list/delete compatible)
UPDATE api_keys SET scopes = 'image:upload,image:read,image:delete' WHERE scopes IS NULL OR scopes = '';

CREATE INDEX IF NOT EXISTS idx_api_keys_revoked_at ON api_keys(revoked_at);
