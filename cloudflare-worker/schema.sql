-- Meu Busão v2.0 — Schema Cloudflare D1 (SQLite na borda)
-- Armazena reportes estruturados (ZERO texto livre) com expiração dinâmica (TTL),
-- renovação por confirmação e histórico para estatísticas por linha.

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city_id TEXT NOT NULL DEFAULT 'bh',
  line_code TEXT NOT NULL,
  direction_key TEXT NOT NULL DEFAULT '',
  slot_time TEXT NOT NULL DEFAULT '',
  vehicle_number TEXT NOT NULL DEFAULT '',
  tag_id TEXT NOT NULL,
  category TEXT NOT NULL,
  ttl_min INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  confirmations INTEGER NOT NULL DEFAULT 1,
  flags_count INTEGER NOT NULL DEFAULT 0,
  device_hash TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_reports_active
  ON reports (city_id, line_code, expires_at);

CREATE INDEX IF NOT EXISTS idx_reports_history
  ON reports (city_id, line_code, created_at);

CREATE INDEX IF NOT EXISTS idx_reports_rate
  ON reports (device_hash, created_at);

CREATE TABLE IF NOT EXISTS report_votes (
  report_id INTEGER NOT NULL,
  device_hash TEXT NOT NULL,
  vote_type TEXT NOT NULL, -- 'confirm' | 'flag'
  created_at INTEGER NOT NULL,
  PRIMARY KEY (report_id, device_hash, vote_type)
);

-- Cache compartilhado de geocodificação (evita limite de 1 req/s do Nominatim OSM)
CREATE TABLE IF NOT EXISTS geocode_cache (
  query_key TEXT PRIMARY KEY,
  city_id TEXT NOT NULL DEFAULT 'bh',
  results_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_geocode_updated
  ON geocode_cache (updated_at);
