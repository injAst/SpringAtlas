PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS springs (
  id TEXT PRIMARY KEY,                -- UUID v4
  name TEXT NOT NULL,
  alt_names TEXT DEFAULT '',
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  district TEXT DEFAULT '',
  nearest_settlement TEXT DEFAULT '',
  spring_type TEXT DEFAULT '',        -- нисходящий/восходящий, реокрен/лимнокрен
  description TEXT DEFAULT '',
  captage TEXT DEFAULT '',            -- обустройство: каптаж/колодец/труба/нет
  sanitary_state TEXT DEFAULT '',
  usage TEXT DEFAULT '',              -- питьевое/купание/полив
  seasonality TEXT DEFAULT '',        -- постоянный/пересыхает
  threats TEXT DEFAULT '',
  source TEXT DEFAULT '',             -- откуда данные
  survey_date TEXT,
  tags TEXT DEFAULT '',               -- через запятую
  cover_photo_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  FOREIGN KEY (cover_photo_id) REFERENCES photos(id) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  spring_id TEXT NOT NULL REFERENCES springs(id),
  file_name TEXT NOT NULL,            -- sha256.jpg в media/originals
  width INTEGER,
  height INTEGER,
  caption TEXT DEFAULT '',
  taken_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(spring_id, sha256)
);

CREATE TABLE IF NOT EXISTS measurements (
  id TEXT PRIMARY KEY,
  spring_id TEXT NOT NULL REFERENCES springs(id),
  measured_at TEXT NOT NULL,
  parameter TEXT NOT NULL,            -- temp_c / ph / ec_us / debit_lps / nitrate_mgl ...
  value REAL NOT NULL,
  unit TEXT NOT NULL,
  method TEXT DEFAULT '',
  author TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,               -- create/update/delete/import/export
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_springs_district ON springs(district);
CREATE INDEX IF NOT EXISTS idx_springs_deleted_at ON springs(deleted_at);
CREATE INDEX IF NOT EXISTS idx_photos_spring_id ON photos(spring_id);
CREATE INDEX IF NOT EXISTS idx_measurements_spring_id ON measurements(spring_id);

-- Полнотекстовый поиск (при выборке всегда JOIN springs с фильтром deleted_at IS NULL и префиксным поиском query*)
CREATE VIRTUAL TABLE IF NOT EXISTS springs_fts USING fts5(
  name,
  alt_names,
  description,
  content='springs',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS springs_ai AFTER INSERT ON springs BEGIN
  INSERT INTO springs_fts(rowid, name, alt_names, description)
  VALUES (new.rowid, new.name, new.alt_names, new.description);
END;

CREATE TRIGGER IF NOT EXISTS springs_ad AFTER DELETE ON springs BEGIN
  INSERT INTO springs_fts(springs_fts, rowid, name, alt_names, description)
  VALUES ('delete', old.rowid, old.name, old.alt_names, old.description);
END;

CREATE TRIGGER IF NOT EXISTS springs_au AFTER UPDATE ON springs BEGIN
  INSERT INTO springs_fts(springs_fts, rowid, name, alt_names, description)
  VALUES ('delete', old.rowid, old.name, old.alt_names, old.description);
  INSERT INTO springs_fts(rowid, name, alt_names, description)
  VALUES (new.rowid, new.name, new.alt_names, new.description);
END;

PRAGMA user_version = 1;
