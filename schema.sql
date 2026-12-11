-- اتعملت خلاص على قاعدة البيانات alex-trip-db، الملف ده للرجوع له بس
CREATE TABLE IF NOT EXISTS registrations (
  code INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  parent_phone TEXT NOT NULL,
  school TEXT NOT NULL,
  center TEXT NOT NULL,
  teacher TEXT NOT NULL DEFAULT '',
  paid INTEGER NOT NULL DEFAULT 0,
  paid_at INTEGER
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
