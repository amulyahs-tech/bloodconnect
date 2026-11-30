const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const { getDbClient } = require('./client');
const { initSchema } = require('./schema');

/**
 * Converts CSV timestamps like "25-11-2026 20:56" into ISO 8601 strings.
 */
function toIsoTimestamp(raw) {
  if (!raw) return new Date().toISOString();
  const trimmed = String(raw).trim();
  const match = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})$/);
  if (match) {
    const [, dd, mm, yyyy, hh, min] = match;
    return `${yyyy}-${mm}-${dd}T${hh}:${min}:00.000Z`;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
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

async function seedDatabase(db = getDbClient(), options = {}) {
  await initSchema(db);

  const countRes = await db.execute('SELECT COUNT(*) AS total FROM blood_banks');
  const existingCount = Number(countRes.rows[0]?.total || 0);
  if (existingCount > 0 && !options.force) {
    return { seeded: false, banksCount: existingCount };
  }

  if (options.force) {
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
      toIsoTimestamp(row.last_updated),
    ],
  }));

  await db.batch(bankStatements, 'write');
  await db.batch(stockStatements, 'write');

  return {
    seeded: true,
    banksCount: bankRows.length,
    inventoryCount: stockRows.length,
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
