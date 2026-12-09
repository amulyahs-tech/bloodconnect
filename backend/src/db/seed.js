const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { parse } = require('csv-parse/sync');
const { getDbClient } = require('./client');
const { initSchema } = require('./schema');

const SNAPSHOT_ANCHOR_MS = Date.UTC(2026, 10, 26, 14, 0, 0);

/**
 * Converts CSV timestamps like "25-11-2026 20:56" into ISO 8601 strings
 * anchored relative to `nowMs` so Green (<=2d), Yellow (2–4d), and Red (>4d)
 * freshness tiers remain balanced whenever the database is seeded.
 */
function toIsoTimestamp(raw, nowMs = Date.now(), anchorMs = SNAPSHOT_ANCHOR_MS) {
  if (!raw) return new Date(nowMs).toISOString();
  const trimmed = String(raw).trim();
  const match = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})$/);
  let parsedMs;
  if (match) {
    const [, dd, mm, yyyy, hh, min] = match;
    parsedMs = Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(min), 0);
  } else {
    const parsed = new Date(trimmed);
    parsedMs = parsed.getTime();
  }
  if (Number.isNaN(parsedMs)) return new Date(nowMs).toISOString();
  const ageMs = Math.max(0, anchorMs - parsedMs);
  return new Date(nowMs - ageMs).toISOString();
}

function resolveCsvPaths(dataDir) {
  const candidates = [
    dataDir,
    path.resolve(__dirname, '../../..'),
    path.resolve(__dirname, '../../data'),
  ].filter(Boolean);

  for (const dir of candidates) {
    const banksPath = path.join(dir, 'blood_banks_cleaned.csv');
    const stockPath = path.join(dir, 'blood_stock.csv');
    if (fs.existsSync(banksPath) && fs.existsSync(stockPath)) {
      return { banksPath, stockPath };
    }
  }
  throw new Error('Could not locate blood_banks_cleaned.csv and blood_stock.csv');
}

async function executeBatchChunked(db, statements, chunkSize = 100) {
  for (let i = 0; i < statements.length; i += chunkSize) {
    await db.batch(statements.slice(i, i + chunkSize), 'write');
  }
}

async function seedAdminCredentials(db = getDbClient(), options = {}) {
  if (options.force) {
    await db.execute('DELETE FROM admin_credentials');
  }

  const banksRes = await db.execute('SELECT bank_id FROM blood_banks ORDER BY bank_id ASC');
  if (banksRes.rows.length === 0) {
    return { seededAdmins: false, count: 0 };
  }

  const checkAdmin = await db.execute({
    sql: "SELECT COUNT(*) AS total FROM admin_credentials WHERE username = 'admin'",
    args: [],
  });
  if (Number(checkAdmin.rows[0]?.total || 0) > 0 && !options.force) {
    return { seededAdmins: false, count: Number(checkAdmin.rows[0].total) };
  }

  const adminPass = process.env.ADMIN_DEFAULT_PASSWORD || 'bloodconnect123';
  const staffPass = process.env.STAFF_DEFAULT_PASSWORD || 'staff123';
  const adminHash = bcrypt.hashSync(adminPass, 10);
  const staffHash = bcrypt.hashSync(staffPass, 10);

  const firstBankId = Number(banksRes.rows[0].bank_id);
  const statements = [
    {
      sql: `INSERT OR IGNORE INTO admin_credentials (bank_id, username, password_hash, role)
            VALUES (?, ?, ?, ?)`,
      args: [firstBankId, 'admin', adminHash, 'super_admin'],
    },
    ...banksRes.rows.map((r) => ({
      sql: `INSERT OR IGNORE INTO admin_credentials (bank_id, username, password_hash, role)
            VALUES (?, ?, ?, ?)`,
      args: [Number(r.bank_id), `bank${Number(r.bank_id)}`, staffHash, 'staff'],
    })),
  ];

  await db.batch(statements, 'write');
  return { seededAdmins: true, count: statements.length };
}

async function seedDatabase(db = getDbClient(), options = {}) {
  await initSchema(db);

  const countRes = await db.execute('SELECT COUNT(*) AS total FROM blood_banks');
  const existingCount = Number(countRes.rows[0]?.total || 0);
  const nowMs = Date.now();
  if (existingCount > 0 && !options.force) {
    await seedAdminCredentials(db);
    const latestRes = await db.execute('SELECT MAX(last_update_timestamp) AS latest FROM inventory');
    const latestIso = latestRes.rows[0]?.latest;
    const latestMs = latestIso ? new Date(latestIso).getTime() : 0;
    if (!latestMs || nowMs - latestMs > 5 * 24 * 3600 * 1000) {
      try {
        const { stockPath } = resolveCsvPaths(options.dataDir);
        const stockRows = parse(fs.readFileSync(stockPath, 'utf8'), { columns: true, skip_empty_lines: true, trim: true });
        const refreshStatements = stockRows.map((row) => ({
          sql: 'UPDATE inventory SET last_update_timestamp = ? WHERE inventory_id = ?',
          args: [toIsoTimestamp(row.last_updated, nowMs), Number(row.record_id)],
        }));
        if (refreshStatements.length > 0) {
          await executeBatchChunked(db, refreshStatements, 100);
        }
      } catch {
        // ignore if CSV not present
      }
    }
    return { seeded: false, banksCount: existingCount };
  }

  if (options.force) {
    await db.execute('DELETE FROM admin_credentials');
    await db.execute('DELETE FROM reminder_logs');
    await db.execute('DELETE FROM inventory');
    await db.execute('DELETE FROM blood_banks');
  }

  const { banksPath, stockPath } = resolveCsvPaths(options.dataDir);
  const banksCsv = fs.readFileSync(banksPath, 'utf8');
  const stockCsv = fs.readFileSync(stockPath, 'utf8');

  const bankRows = parse(banksCsv, { columns: true, skip_empty_lines: true, trim: true });
  const stockRows = parse(stockCsv, { columns: true, skip_empty_lines: true, trim: true });

  const bankStatements = bankRows.map((row) => ({
    sql: `INSERT INTO blood_banks (bank_id, name, city, state, country, address, phone, email)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      Number(row.bank_id),
      row.bank_name,
      row.city,
      row.state || '',
      row.country || 'India',
      row.address || '',
      row.contact_number,
      row.email,
    ],
  }));

  const stockStatements = stockRows.map((row) => ({
    sql: `INSERT INTO inventory (inventory_id, bank_id, blood_group, available_units, last_update_timestamp)
          VALUES (?, ?, ?, ?, ?)`,
    args: [
      Number(row.record_id),
      Number(row.bank_id),
      row.blood_type,
      Number(row.units_available) || 0,
      toIsoTimestamp(row.last_updated, nowMs),
    ],
  }));

  await executeBatchChunked(db, bankStatements, 100);
  await executeBatchChunked(db, stockStatements, 100);
  const adminResult = await seedAdminCredentials(db, options);

  return {
    seeded: true,
    banksCount: bankRows.length,
    inventoryCount: stockRows.length,
    adminsCount: adminResult.count,
  };
}

if (require.main === module) {
  require('dotenv').config();
  seedDatabase(getDbClient(), { force: process.argv.includes('--force') })
    .then((result) => {
      console.log('Seed complete:', result);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}

module.exports = {
  seedDatabase,
  toIsoTimestamp,
};
