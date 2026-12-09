const { getDbClient } = require('./client');

const BLOOD_GROUPS = ['O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'];

async function initSchema(db = getDbClient()) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS blood_banks (
      bank_id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'India',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE
    )`,
    `CREATE TABLE IF NOT EXISTS inventory (
      inventory_id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_id INTEGER NOT NULL,
      blood_group TEXT NOT NULL,
      available_units INTEGER NOT NULL DEFAULT 0,
      last_update_timestamp TEXT NOT NULL,
      FOREIGN KEY (bank_id) REFERENCES blood_banks(bank_id) ON DELETE CASCADE,
      UNIQUE (bank_id, blood_group)
    )`,
    `CREATE TABLE IF NOT EXISTS admin_credentials (
      admin_id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_id INTEGER NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'staff',
      FOREIGN KEY (bank_id) REFERENCES blood_banks(bank_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS reminder_logs (
      reminder_id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_id INTEGER NOT NULL,
      email TEXT NOT NULL,
      stale_hours REAL NOT NULL,
      status TEXT NOT NULL,
      message TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      FOREIGN KEY (bank_id) REFERENCES blood_banks(bank_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS blood_swaps (
      swap_id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_bank_id INTEGER NOT NULL,
      to_bank_id INTEGER NOT NULL,
      give_blood_group TEXT NOT NULL,
      give_units INTEGER NOT NULL,
      receive_blood_group TEXT,
      receive_units INTEGER NOT NULL DEFAULT 0,
      swap_type TEXT NOT NULL DEFAULT 'swap',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TEXT NOT NULL,
      FOREIGN KEY (from_bank_id) REFERENCES blood_banks(bank_id) ON DELETE CASCADE,
      FOREIGN KEY (to_bank_id) REFERENCES blood_banks(bank_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS bank_sync_feeds (
      feed_id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_id INTEGER NOT NULL UNIQUE,
      feed_url TEXT NOT NULL,
      api_key TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_synced_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'pending',
      last_message TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (bank_id) REFERENCES blood_banks(bank_id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_city ON blood_banks(city)`,
    `CREATE INDEX IF NOT EXISTS idx_group ON inventory(blood_group)`,
    `CREATE INDEX IF NOT EXISTS idx_bank_group ON inventory(bank_id, blood_group)`,
  ];

  for (const sql of statements) {
    await db.execute(sql);
  }
}

module.exports = {
  BLOOD_GROUPS,
  initSchema,
};
