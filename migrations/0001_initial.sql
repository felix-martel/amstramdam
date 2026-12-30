-- Initial D1 schema for persistent anonymized ghost guesses and leaderboards.
CREATE TABLE IF NOT EXISTS guesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset_id TEXT NOT NULL,
  level INTEGER NOT NULL,
  place_name TEXT NOT NULL,
  guess_lon REAL NOT NULL,
  guess_lat REAL NOT NULL,
  dist_km REAL NOT NULL,
  delay_ms INTEGER NOT NULL,
  score INTEGER NOT NULL,
  precision_mode INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_guesses_dataset_place
  ON guesses (dataset_id, place_name, created_at DESC);

CREATE TABLE IF NOT EXISTS leaderboard_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset_id TEXT NOT NULL,
  level INTEGER NOT NULL,
  precision_mode INTEGER NOT NULL DEFAULT 0,
  n_runs INTEGER NOT NULL,
  pseudo TEXT NOT NULL,
  score INTEGER NOT NULL,
  median_dist_km REAL,
  median_delay_ms INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_top
  ON leaderboard_runs (dataset_id, level, precision_mode, score DESC);
